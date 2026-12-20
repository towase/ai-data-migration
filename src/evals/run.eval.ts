import { mkdirSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { TARGET_FIELD_NAMES } from "@/domain/target-schema";
import { parseCsv } from "@/engine/parse-csv";
import { DEFAULT_MODEL_ID, resolveModel } from "@/llm/model";
import { proposeMapping } from "@/llm/propose";
import { EVAL_CASES } from "./cases";
import { scoreProposal, summarize, type Trial } from "./score";

// 実際の LLM の API を呼んで提案の精度を測る。費用がかかるので pnpm eval でだけ実行する。
// 合格の基準は置かない。数字を見て、プロンプトやモデルを変えるかどうかを人間が判断する。

const MODELS = (process.env.EVAL_MODELS || `${DEFAULT_MODEL_ID},openai:gpt-6-luna`)
  .split(",")
  .map((id) => id.trim())
  .filter(Boolean);
const TRIALS = Number(process.env.EVAL_TRIALS || 3);
// 一部のケースだけをやり直すときに使う（カンマ区切りのケース名）
const ONLY = (process.env.EVAL_CASES || "").split(",").filter(Boolean);
const CASES = EVAL_CASES.filter((c) => ONLY.length === 0 || ONLY.includes(c.name));

/** 設定や残高の問題。続けても全件が同じ理由で失敗するので、すぐに止める。 */
const FATAL = new Set(["auth", "rate_limited"]);

const percent = (value: number) => `${Math.round(value * 100)}%`;

it("提案の精度を測る", async () => {
  const trials: Trial[] = [];

  for (const modelId of MODELS) {
    const model = resolveModel(modelId);
    for (const testCase of CASES) {
      const parsed = parseCsv(new TextEncoder().encode(testCase.csvText));
      if (!parsed.ok) throw new Error(`${testCase.name}: ${parsed.error.message}`);
      const csv = parsed.csv;

      const runs = await Promise.all(
        Array.from({ length: TRIALS }, async (_, i): Promise<Trial> => {
          const startedAt = Date.now();
          const result = await proposeMapping({ model, csv });
          return {
            model: modelId,
            caseName: testCase.name,
            trial: i + 1,
            failure: result.ok ? null : result.error.code,
            scores: result.ok ? scoreProposal(testCase, csv, result.plan) : null,
            plan: result.ok ? result.plan : null,
            attempts: result.attempts,
            durationMs: Date.now() - startedAt,
          };
        }),
      );
      const fatal = runs.find((run) => run.failure !== null && FATAL.has(run.failure));
      if (fatal) {
        throw new Error(
          `${modelId} を呼び出せませんでした（${fatal.failure}）。API キーと利用残高を確かめてから、もう一度 pnpm eval を実行してください。`,
        );
      }
      trials.push(...runs);
      console.log(
        `${modelId} ${testCase.name}: ${runs
          .map((run) =>
            run.scores === null
              ? `失敗(${run.failure})`
              : `${TARGET_FIELD_NAMES.filter((f) => run.scores?.[f]).length}/${TARGET_FIELD_NAMES.length}`,
          )
          .join(" ")}`,
      );
    }
  }

  const summaries = summarize(trials);
  for (const summary of summaries) {
    console.log(`\n== ${summary.model}（${summary.trials} 回、失敗 ${summary.failures} 回）==`);
    console.table(
      Object.fromEntries(
        TARGET_FIELD_NAMES.map((f) => [f, { 正解率: percent(summary.fieldAccuracy[f]) }]),
      ),
    );
    console.table(
      Object.fromEntries(
        summary.perCase.map((c) => [
          c.caseName,
          { 満点: `${c.allCorrect}/${c.trials}`, 不正解のあった項目: c.wrongFields.join(", ") },
        ]),
      ),
    );
    console.log(
      `7 項目すべて正解: ${percent(summary.allCorrectRate)}、毎回すべて正解だったケース: ${percent(summary.stableCaseRate)}`,
    );
  }

  mkdirSync("evals/results", { recursive: true });
  const path = `evals/results/${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  writeFileSync(path, JSON.stringify({ models: MODELS, trials: TRIALS, summaries, runs: trials }, null, 2));
  console.log(`\n結果を ${path} に保存しました。`);

  expect(trials).toHaveLength(MODELS.length * CASES.length * TRIALS);
});
