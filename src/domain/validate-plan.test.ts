import { describe, expect, it } from "vitest";
import { SAMPLE_HEADERS, validPlan } from "./fixtures";
import type { FieldMapping, MappingPlan } from "./mapping";
import type { TargetFieldName } from "./target-schema";
import { validatePlan } from "./validate-plan";

function codes(plan: MappingPlan) {
  return validatePlan(plan, SAMPLE_HEADERS).map((i) => `${i.target}:${i.code}`);
}

function replace(target: TargetFieldName, mapping: FieldMapping): MappingPlan {
  const plan = validPlan();
  return {
    mappings: plan.mappings.map((m) => (m.target === target ? mapping : m)),
  };
}

describe("validatePlan", () => {
  it("正しいマッピング案には指摘がない", () => {
    expect(validatePlan(validPlan(), SAMPLE_HEADERS)).toEqual([]);
  });

  it("項目が欠けていると指摘する", () => {
    const plan = validPlan();
    plan.mappings = plan.mappings.filter((m) => m.target !== "address");
    expect(codes(plan)).toEqual(["address:missing_target"]);
  });

  it("同じ項目が重複していると指摘する", () => {
    const plan = validPlan();
    plan.mappings.push({ target: "address", kind: "unmapped", reason: "" });
    expect(codes(plan)).toEqual(["address:duplicate_target"]);
  });

  it("項目の順序がスキーマと違うと指摘する", () => {
    const plan = validPlan();
    plan.mappings.reverse();
    expect(codes(plan)).toEqual(["null:target_order"]);
  });

  it("company_name を unmapped にできない", () => {
    const plan = replace("company_name", {
      target: "company_name",
      kind: "unmapped",
      reason: "見つからない",
    });
    expect(codes(plan)).toEqual(["company_name:required_unmapped"]);
  });

  it("CSV にない列の参照を指摘する（copy）", () => {
    const plan = replace("email", {
      target: "email",
      kind: "mapped",
      source: { op: "copy", column: "E-mail" },
      steps: [],
      reason: "",
    });
    expect(codes(plan)).toEqual(["email:unknown_column"]);
  });

  it("CSV にない列の参照を指摘する（concat）", () => {
    const plan = replace("contact_name", {
      target: "contact_name",
      kind: "mapped",
      source: { op: "concat", columns: ["姓", "ミドルネーム"], separator: " " },
      steps: [],
      reason: "",
    });
    expect(codes(plan)).toEqual(["contact_name:unknown_column"]);
  });

  it("同じ操作の重複を指摘する", () => {
    const plan = replace("email", {
      target: "email",
      kind: "mapped",
      source: { op: "copy", column: "メール" },
      steps: [{ op: "trim" }, { op: "trim" }],
      reason: "",
    });
    expect(codes(plan)).toEqual(["email:duplicate_step"]);
  });

  it("対応表の変換元の重複を指摘する", () => {
    const plan = replace("is_active", {
      target: "is_active",
      kind: "mapped",
      source: { op: "copy", column: "状態" },
      steps: [
        {
          op: "map_value",
          entries: [
            { from: "有効", to: "true" },
            { from: "有効", to: "false" },
          ],
        },
      ],
      reason: "",
    });
    expect(codes(plan)).toEqual(["is_active:duplicate_map_from"]);
  });

  it("registered_at に parse_date がないと指摘する", () => {
    const plan = replace("registered_at", {
      target: "registered_at",
      kind: "mapped",
      source: { op: "copy", column: "登録日" },
      steps: [{ op: "trim" }],
      reason: "",
    });
    expect(codes(plan)).toEqual(["registered_at:parse_date_required"]);
  });

  it("日付でない項目の parse_date を指摘する", () => {
    const plan = replace("email", {
      target: "email",
      kind: "mapped",
      source: { op: "copy", column: "メール" },
      steps: [{ op: "parse_date", format: "YYYY-MM-DD" }],
      reason: "",
    });
    expect(codes(plan)).toEqual(["email:parse_date_forbidden"]);
  });

  it("is_active に map_value がないと指摘する", () => {
    const plan = replace("is_active", {
      target: "is_active",
      kind: "mapped",
      source: { op: "copy", column: "状態" },
      steps: [{ op: "trim" }],
      reason: "",
    });
    expect(codes(plan)).toEqual(["is_active:map_value_required"]);
  });

  it("is_active の変換先が true、false、NULL 以外なら指摘する", () => {
    const plan = replace("is_active", {
      target: "is_active",
      kind: "mapped",
      source: { op: "copy", column: "状態" },
      steps: [
        {
          op: "map_value",
          entries: [
            { from: "有効", to: "yes" },
            { from: "無効", to: "false" },
            { from: "不明", to: null },
          ],
        },
      ],
      reason: "",
    });
    expect(codes(plan)).toEqual(["is_active:invalid_boolean_value"]);
  });

  it("文字列の項目では map_value の変換先を制限しない", () => {
    const plan = replace("address", {
      target: "address",
      kind: "mapped",
      source: { op: "copy", column: "状態" },
      steps: [{ op: "map_value", entries: [{ from: "有効", to: "東京" }] }],
      reason: "",
    });
    expect(codes(plan)).toEqual([]);
  });

  it("複数の問題をまとめて返す", () => {
    const plan = replace("registered_at", {
      target: "registered_at",
      kind: "mapped",
      source: { op: "copy", column: "作成日" },
      steps: [],
      reason: "",
    });
    expect(codes(plan)).toEqual([
      "registered_at:unknown_column",
      "registered_at:parse_date_required",
    ]);
  });
});
