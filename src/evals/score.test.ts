import { describe, expect, it } from "vitest";
import { validatePlan } from "@/domain/validate-plan";
import { convertRows } from "@/engine/convert";
import { parseCsv, type ParsedCsv } from "@/engine/parse-csv";
import { buildProposalInput } from "@/llm/prompt";
import { EVAL_CASES } from "./cases";
import { scoreProposal, summarize, type Trial } from "./score";

function parse(text: string): ParsedCsv {
  const parsed = parseCsv(new TextEncoder().encode(text));
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.csv;
}

describe("Evals のケース", () => {
  it.each(EVAL_CASES)("$name: 正解の案は検証を通り、全行を変換できる", (c) => {
    const csv = parse(c.csvText);
    for (const plan of [
      c.golden,
      ...Object.values(c.alternatives ?? {})
        .flat()
        .map((alt) => ({
          mappings: c.golden.mappings.map((m) => (m.target === alt.target ? alt : m)),
        })),
    ]) {
      expect(validatePlan(plan, csv.headers)).toEqual([]);
      expect(convertRows(plan, csv).errors).toEqual([]);
    }
  });

  it.each(EVAL_CASES)("$name: 正解の案そのものは満点になる", (c) => {
    const scores = scoreProposal(c, parse(c.csvText), c.golden);
    expect(Object.values(scores).every(Boolean)).toBe(true);
  });

  it.each(EVAL_CASES)("$name: 区分の列の値が LLM への入力にすべて入る", (c) => {
    // 対応表は値の一覧から作るので、一覧に出ない値があると正解を出せないケースになる
    const csv = parse(c.csvText);
    const input = JSON.stringify(buildProposalInput(csv));
    for (const m of c.golden.mappings) {
      if (m.kind !== "mapped") continue;
      for (const step of m.steps) {
        if (step.op !== "map_value") continue;
        for (const entry of step.entries) expect(input).toContain(`"${entry.from}"`);
      }
    }
  });
});

describe("scoreProposal", () => {
  const c = EVAL_CASES.find((x) => x.name === "ja-basic");
  if (c === undefined) throw new Error("ja-basic がありません");
  const csv = parse(c.csvText);
  const replace = (target: string, patch: object) => ({
    mappings: c.golden.mappings.map((m) =>
      m.target === target ? ({ ...m, ...patch } as typeof m) : m,
    ),
  });

  it("加工の順序と reason が違っても、結果が同じなら正解にする", () => {
    const proposed = {
      mappings: c.golden.mappings.map((m) =>
        m.kind === "mapped" && m.target === "email"
          ? { ...m, reason: "別の理由", steps: [...m.steps] }
          : m,
      ),
    };
    expect(scoreProposal(c, csv, proposed).email).toBe(true);
  });

  it("認めている書き方は正解にする", () => {
    const alt = c.alternatives?.is_active?.[0];
    if (alt === undefined) throw new Error("alternatives がありません");
    const proposed = {
      mappings: c.golden.mappings.map((m) => (m.target === "is_active" ? alt : m)),
    };
    expect(scoreProposal(c, csv, proposed).is_active).toBe(true);
  });

  it("別の列を使った項目だけを不正解にする", () => {
    const proposed = replace("email", { source: { op: "copy", column: "備考" } });
    const scores = scoreProposal(c, csv, proposed);
    expect(scores.email).toBe(false);
    expect(scores.company_name && scores.registered_at && scores.is_active).toBe(true);
  });

  it("対応づけるべき項目を unmapped にしたら不正解にする", () => {
    const proposed = {
      mappings: c.golden.mappings.map((m) =>
        m.target === "address"
          ? { target: m.target, kind: "unmapped" as const, reason: "" }
          : m,
      ),
    };
    expect(scoreProposal(c, csv, proposed).address).toBe(false);
  });

  it("行のエラーが出る項目は不正解にする", () => {
    const proposed = replace("registered_at", {
      steps: [{ op: "parse_date", format: "YYYY-MM-DD" }],
    });
    const scores = scoreProposal(c, csv, proposed);
    expect(scores.registered_at).toBe(false);
    expect(scores.email).toBe(true);
  });
});

describe("summarize", () => {
  it("モデルごとに項目の正解率と、安定して満点だったケースの割合を出す", () => {
    const ok = Object.fromEntries(
      ["company_name", "contact_name", "email", "phone_number", "address", "registered_at", "is_active"].map(
        (f) => [f, true],
      ),
    ) as Trial["scores"];
    const base = { model: "m", attempts: 1, durationMs: 1, plan: null };
    const trials: Trial[] = [
      { ...base, caseName: "a", trial: 1, failure: null, scores: ok },
      { ...base, caseName: "a", trial: 2, failure: null, scores: ok },
      { ...base, caseName: "b", trial: 1, failure: null, scores: { ...ok!, email: false } },
      { ...base, caseName: "b", trial: 2, failure: "invalid_plan", scores: null },
    ];
    const [summary] = summarize(trials);
    expect(summary?.failures).toBe(1);
    expect(summary?.allCorrectRate).toBe(0.5);
    expect(summary?.stableCaseRate).toBe(0.5);
    expect(summary?.fieldAccuracy.email).toBe(0.5);
    expect(summary?.fieldAccuracy.company_name).toBe(0.75);
    expect(summary?.perCase[1]?.wrongFields).toContain("email");
  });
});
