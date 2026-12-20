import type { FieldMapping, MappingPlan } from "./mapping";
import { TARGET_FIELD_NAMES, type TargetFieldName } from "./target-schema";

export type PlanIssueCode =
  | "missing_target"
  | "duplicate_target"
  | "target_order"
  | "required_unmapped"
  | "unknown_column"
  | "duplicate_step"
  | "duplicate_map_from"
  | "parse_date_required"
  | "parse_date_forbidden"
  | "map_value_required"
  | "invalid_boolean_value";

export type PlanIssue = {
  code: PlanIssueCode;
  target: TargetFieldName | null;
  message: string;
};

/**
 * Zod では表せない、マッピング案の意味の検証。
 * LLM の提案にも人間が修正した案にも同じ関数を通し、検証の抜け道を作らない。
 */
export function validatePlan(
  plan: MappingPlan,
  headers: readonly string[],
): PlanIssue[] {
  return [
    ...validateTargets(plan),
    ...plan.mappings.flatMap((mapping) => validateMapping(mapping, headers)),
  ];
}

function validateTargets(plan: MappingPlan): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const targets = plan.mappings.map((m) => m.target);

  for (const name of TARGET_FIELD_NAMES) {
    const count = targets.filter((t) => t === name).length;
    if (count === 0) {
      issues.push({
        code: "missing_target",
        target: name,
        message: `${name} の対応がありません。対応づけるか、対応づけない理由を指定してください。`,
      });
    } else if (count > 1) {
      issues.push({
        code: "duplicate_target",
        target: name,
        message: `${name} の対応が ${count} 件あります。1 件にしてください。`,
      });
    }
  }

  // 順序を固定しておくと、同じ内容の案が必ず同じ JSON になり、承認のハッシュに使える。
  const ordered =
    targets.length === TARGET_FIELD_NAMES.length &&
    TARGET_FIELD_NAMES.every((name, i) => targets[i] === name);
  if (issues.length === 0 && !ordered) {
    issues.push({
      code: "target_order",
      target: null,
      message: `項目を ${TARGET_FIELD_NAMES.join("、")} の順に並べてください。`,
    });
  }
  return issues;
}

function validateMapping(
  mapping: FieldMapping,
  headers: readonly string[],
): PlanIssue[] {
  const { target } = mapping;

  if (mapping.kind === "unmapped") {
    return target === "company_name"
      ? [
          {
            code: "required_unmapped",
            target,
            message:
              "company_name は必須です。CSV の列を対応づけてください。",
          },
        ]
      : [];
  }

  const issues: PlanIssue[] = [];
  const { source, steps } = mapping;

  const columns = source.op === "copy" ? [source.column] : source.columns;
  for (const column of columns) {
    if (!headers.includes(column)) {
      issues.push({
        code: "unknown_column",
        target,
        message: `列「${column}」は CSV にありません。CSV にある列を選んでください。`,
      });
    }
  }

  const ops = steps.map((s) => s.op);
  for (const op of new Set(ops)) {
    if (ops.filter((o) => o === op).length > 1) {
      issues.push({
        code: "duplicate_step",
        target,
        message: `${op} が複数あります。同じ操作は 1 回だけにしてください。`,
      });
    }
  }

  for (const step of steps) {
    if (step.op !== "map_value") continue;
    const froms = step.entries.map((e) => e.from);
    for (const from of new Set(froms)) {
      if (froms.filter((f) => f === from).length > 1) {
        issues.push({
          code: "duplicate_map_from",
          target,
          message: `対応表に変換元「${from}」が複数あります。1 行にしてください。`,
        });
      }
    }
    if (target === "is_active") {
      for (const { from, to } of step.entries) {
        if (to !== null && to !== "true" && to !== "false") {
          issues.push({
            code: "invalid_boolean_value",
            target,
            message: `「${from}」の変換先「${to}」は使えません。true、false、NULL のどれかにしてください。`,
          });
        }
      }
    }
  }

  const hasParseDate = ops.includes("parse_date");
  if (target === "registered_at" && !hasParseDate) {
    issues.push({
      code: "parse_date_required",
      target,
      message: "registered_at には parse_date を追加し、日付の書式を選んでください。",
    });
  }
  if (target !== "registered_at" && hasParseDate) {
    issues.push({
      code: "parse_date_forbidden",
      target,
      message: `${target} は日付の項目ではありません。parse_date を外してください。`,
    });
  }
  if (target === "is_active" && !ops.includes("map_value")) {
    issues.push({
      code: "map_value_required",
      target,
      message:
        "is_active には map_value を追加し、元の値を true か false に対応させてください。",
    });
  }

  return issues;
}
