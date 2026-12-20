import type { FieldMapping, MappingPlan } from "@/domain/mapping";
import { TARGET_FIELD_NAMES, type TargetFieldName } from "@/domain/target-schema";
import { convertRows } from "@/engine/convert";
import type { ParsedCsv } from "@/engine/parse-csv";

export type FieldScores = Record<TargetFieldName, boolean>;

function mappingFor(plan: MappingPlan, target: TargetFieldName): FieldMapping {
  const found = plan.mappings.find((m) => m.target === target);
  if (found === undefined) throw new Error(`${target} のマッピングがありません`);
  return found;
}

/**
 * 1 項目だけを差し替えた案で変換し、その項目の全行の値を返す。
 * ほかの項目を正解の案のままにするのは、別の項目のエラーで行が除かれて、この項目まで不正解に見えるのを防ぐため。
 */
function columnValues(
  golden: MappingPlan,
  csv: ParsedCsv,
  replacement: FieldMapping,
): string | null {
  const mixed: MappingPlan = {
    mappings: golden.mappings.map((m) =>
      m.target === replacement.target ? replacement : m,
    ),
  };
  try {
    const { records, errors } = convertRows(mixed, csv);
    if (errors.length > 0) return null;
    return JSON.stringify(records.map((r) => [r.row, r.record[replacement.target]]));
  } catch {
    return null;
  }
}

/**
 * LLM の提案を項目ごとに採点する。正解の案（または認めている書き方）と変換結果が全行で一致した項目が正解。
 * 加工の順序や reason が違っても、結果が同じなら正解になる。
 */
export function scoreProposal(
  testCase: {
    golden: MappingPlan;
    alternatives?: Partial<Record<TargetFieldName, FieldMapping[]>>;
  },
  csv: ParsedCsv,
  proposed: MappingPlan,
): FieldScores {
  const scores = {} as FieldScores;
  for (const target of TARGET_FIELD_NAMES) {
    const accepted = [
      mappingFor(testCase.golden, target),
      ...(testCase.alternatives?.[target] ?? []),
    ].map((m) => columnValues(testCase.golden, csv, m));
    const actual = columnValues(testCase.golden, csv, mappingFor(proposed, target));
    scores[target] = actual !== null && accepted.includes(actual);
  }
  return scores;
}

export type Trial = {
  model: string;
  caseName: string;
  trial: number;
  /** 提案が失敗したときの種類。成功なら null。 */
  failure: string | null;
  scores: FieldScores | null;
  /** 不正解の原因を調べるために、提案された案を残す。 */
  plan: MappingPlan | null;
  attempts: number;
  durationMs: number;
};

export type ModelSummary = {
  model: string;
  trials: number;
  failures: number;
  /** 全試行のうち、その項目が正解だった割合。 */
  fieldAccuracy: Record<TargetFieldName, number>;
  /** 7 項目すべて正解だった試行の割合。 */
  allCorrectRate: number;
  /** 何回実行しても 7 項目すべて正解だったケースの割合。 */
  stableCaseRate: number;
  perCase: { caseName: string; allCorrect: number; trials: number; wrongFields: string[] }[];
};

const allCorrect = (t: Trial) =>
  t.scores !== null && TARGET_FIELD_NAMES.every((f) => t.scores?.[f]);

export function summarize(trials: Trial[]): ModelSummary[] {
  const models = [...new Set(trials.map((t) => t.model))];
  return models.map((model) => {
    const own = trials.filter((t) => t.model === model);
    const cases = [...new Set(own.map((t) => t.caseName))];
    const perCase = cases.map((caseName) => {
      const runs = own.filter((t) => t.caseName === caseName);
      const wrong = TARGET_FIELD_NAMES.filter((f) => runs.some((t) => !t.scores?.[f]));
      return {
        caseName,
        allCorrect: runs.filter(allCorrect).length,
        trials: runs.length,
        wrongFields: wrong,
      };
    });
    const fieldAccuracy = {} as Record<TargetFieldName, number>;
    for (const f of TARGET_FIELD_NAMES) {
      fieldAccuracy[f] = own.filter((t) => t.scores?.[f]).length / own.length;
    }
    return {
      model,
      trials: own.length,
      failures: own.filter((t) => t.failure !== null).length,
      fieldAccuracy,
      allCorrectRate: own.filter(allCorrect).length / own.length,
      stableCaseRate:
        perCase.filter((c) => c.allCorrect === c.trials).length / perCase.length,
      perCase,
    };
  });
}
