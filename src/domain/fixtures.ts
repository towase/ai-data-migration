import type { MappingPlan } from "./mapping";

// テスト用の架空のデータ。実在の顧客データは使わない。

export const SAMPLE_HEADERS = [
  "会社名",
  "姓",
  "名",
  "メール",
  "電話",
  "登録日",
  "状態",
] as const;

export function validPlan(): MappingPlan {
  return {
    mappings: [
      {
        target: "company_name",
        kind: "mapped",
        source: { op: "copy", column: "会社名" },
        steps: [{ op: "trim" }],
        reason: "列名が会社名",
      },
      {
        target: "contact_name",
        kind: "mapped",
        source: { op: "concat", columns: ["姓", "名"], separator: " " },
        steps: [{ op: "empty_to_null" }],
        reason: "姓と名を結合",
      },
      {
        target: "email",
        kind: "mapped",
        source: { op: "copy", column: "メール" },
        steps: [{ op: "trim" }, { op: "empty_to_null" }],
        reason: "列名がメール",
      },
      {
        target: "phone_number",
        kind: "mapped",
        source: { op: "copy", column: "電話" },
        steps: [{ op: "trim" }, { op: "empty_to_null" }],
        reason: "列名が電話",
      },
      { target: "address", kind: "unmapped", reason: "住所の列がない" },
      {
        target: "registered_at",
        kind: "mapped",
        source: { op: "copy", column: "登録日" },
        steps: [
          { op: "trim" },
          { op: "empty_to_null" },
          { op: "parse_date", format: "YYYY/MM/DD" },
        ],
        reason: "列名が登録日",
      },
      {
        target: "is_active",
        kind: "mapped",
        source: { op: "copy", column: "状態" },
        steps: [
          { op: "trim" },
          { op: "empty_to_null" },
          {
            op: "map_value",
            entries: [
              { from: "有効", to: "true" },
              { from: "無効", to: "false" },
            ],
          },
        ],
        reason: "値が有効と無効の 2 種類",
      },
    ],
  };
}
