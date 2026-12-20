import { createHash } from "node:crypto";
import type { MappingPlan } from "./mapping";

/**
 * 変換の結果を決める部分だけを、キーの順序を固定して取り出す。
 * reason は表示用で結果に影響しないので、書き換えても再承認を求めない。
 */
function canonicalize(plan: MappingPlan) {
  return plan.mappings.map((m) =>
    m.kind === "unmapped"
      ? { target: m.target, kind: m.kind }
      : {
          target: m.target,
          kind: m.kind,
          source:
            m.source.op === "copy"
              ? { op: m.source.op, column: m.source.column }
              : {
                  op: m.source.op,
                  columns: m.source.columns,
                  separator: m.source.separator,
                },
          steps: m.steps.map((step) => {
            switch (step.op) {
              case "trim":
              case "empty_to_null":
                return { op: step.op };
              case "parse_date":
                return { op: step.op, format: step.format };
              case "map_value":
                return {
                  op: step.op,
                  entries: step.entries.map((e) => ({ from: e.from, to: e.to })),
                };
            }
          }),
        },
  );
}

export function hashPlan(plan: MappingPlan): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalize(plan)))
    .digest("hex");
}
