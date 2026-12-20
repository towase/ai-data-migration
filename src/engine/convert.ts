import type { FieldMapping, MappingPlan, Source, Step } from "@/domain/mapping";
import { TARGET_SCHEMA, type TargetFieldName } from "@/domain/target-schema";
import { validatePlan } from "@/domain/validate-plan";
import type { ParsedCsv } from "./parse-csv";
import { isIsoDate, parseDate } from "./parse-date";

export type TargetValue = string | boolean | null;
export type TargetRecord = Record<TargetFieldName, TargetValue>;

export type RowErrorCode =
  | "date_format"
  | "unmatched_value"
  | "invalid_date"
  | "invalid_boolean"
  | "required";

export type RowError = {
  /** 1 行目のデータを 1 と数える。 */
  row: number;
  target: TargetFieldName;
  code: RowErrorCode;
  message: string;
};

export type ConvertedRow = { row: number; record: TargetRecord };

export type ConversionResult = {
  records: ConvertedRow[];
  errors: RowError[];
};

type FieldError = { code: RowErrorCode; message: string };
type FieldResult =
  | { ok: true; value: TargetValue }
  | { ok: false; error: FieldError };

function err(code: RowErrorCode, message: string): FieldResult {
  return { ok: false, error: { code, message } };
}

/**
 * プレビューと本変換の両方がこの関数を使う。AI は呼ばない。
 * 検証を通っていないマッピング案は実行しない。呼び出し側の検証漏れを変換結果の誤りにしないため。
 */
export function convertRows(plan: MappingPlan, csv: ParsedCsv): ConversionResult {
  const issues = validatePlan(plan, csv.headers);
  if (issues.length > 0) {
    throw new Error(
      `検証を通っていないマッピング案は実行できません: ${issues.map((i) => i.code).join(", ")}`,
    );
  }

  const columnIndex = new Map(csv.headers.map((h, i) => [h, i]));
  const cell = (row: string[], column: string) =>
    row[columnIndex.get(column) ?? -1] ?? "";

  const records: ConvertedRow[] = [];
  const errors: RowError[] = [];

  csv.rows.forEach((row, i) => {
    const rowNumber = i + 1;
    const record: Partial<TargetRecord> = {};
    let failed = false;

    for (const mapping of plan.mappings) {
      const result = convertField(mapping, (column) => cell(row, column));
      if (result.ok) {
        record[mapping.target] = result.value;
      } else {
        failed = true;
        errors.push({ row: rowNumber, target: mapping.target, ...result.error });
      }
    }

    // validatePlan が 7 項目そろっていることを保証しているので、失敗がなければ全項目が埋まっている。
    if (!failed) records.push({ row: rowNumber, record: record as TargetRecord });
  });

  return { records, errors };
}

function convertField(
  mapping: FieldMapping,
  cell: (column: string) => string,
): FieldResult {
  if (mapping.kind === "unmapped") return { ok: true, value: null };

  let value: string | null = readSource(mapping.source, cell);
  for (const step of mapping.steps) {
    if (value === null) break;
    const result = applyStep(step, value);
    if (!result.ok) return result;
    value = result.value;
  }
  return toTargetType(mapping.target, value);
}

function readSource(source: Source, cell: (column: string) => string): string {
  switch (source.op) {
    case "copy":
      return cell(source.column);
    case "concat":
      return source.columns
        .map((column) => cell(column).trim())
        .filter((part) => part !== "")
        .join(source.separator);
  }
}

type StepResult =
  | { ok: true; value: string | null }
  | { ok: false; error: FieldError };

function applyStep(step: Step, value: string): StepResult {
  switch (step.op) {
    case "trim":
      return { ok: true, value: value.trim() };
    case "empty_to_null":
      return { ok: true, value: value === "" ? null : value };
    case "parse_date": {
      const date = parseDate(value, step.format);
      if (date !== null) return { ok: true, value: date };
      return {
        ok: false,
        error: {
          code: "date_format",
          message: `「${value}」は書式 ${step.format} の実在する日付ではありません。書式を選び直すか、元のデータを直してください。`,
        },
      };
    }
    case "map_value": {
      const entry = step.entries.find((e) => e.from === value);
      if (entry !== undefined) return { ok: true, value: entry.to };
      return {
        ok: false,
        error: {
          code: "unmatched_value",
          message: `「${value}」が対応表にありません。対応表に行を足してください。`,
        },
      };
    }
  }
}

function toTargetType(target: TargetFieldName, value: string | null): FieldResult {
  const { type, nullable } = TARGET_SCHEMA[target];

  if (value === null || (!nullable && value === "")) {
    return nullable
      ? { ok: true, value: null }
      : err("required", `${target} は必須ですが、値が空です。元のデータを直してください。`);
  }

  switch (type) {
    case "string":
      return { ok: true, value };
    case "date":
      return isIsoDate(value)
        ? { ok: true, value }
        : err(
            "invalid_date",
            `「${value}」は日付（YYYY-MM-DD）ではありません。parse_date のあとに値を変える操作がないか確かめてください。`,
          );
    case "boolean":
      if (value === "true") return { ok: true, value: true };
      if (value === "false") return { ok: true, value: false };
      return err(
        "invalid_boolean",
        `「${value}」は true でも false でもありません。map_value のあとに値を変える操作がないか確かめてください。`,
      );
  }
}
