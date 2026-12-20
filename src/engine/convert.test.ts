import { describe, expect, it } from "vitest";
import { SAMPLE_HEADERS, validPlan } from "@/domain/fixtures";
import type { FieldMapping, MappingPlan } from "@/domain/mapping";
import type { TargetFieldName } from "@/domain/target-schema";
import { convertRows } from "./convert";
import type { ParsedCsv } from "./parse-csv";
import { toCsv } from "./to-csv";

// 会社名, 姓, 名, メール, 電話, 登録日, 状態
function csv(...rows: string[][]): ParsedCsv {
  return { headers: [...SAMPLE_HEADERS], rows };
}

function withMapping(target: TargetFieldName, mapping: FieldMapping): MappingPlan {
  return {
    mappings: validPlan().mappings.map((m) => (m.target === target ? mapping : m)),
  };
}

const GOOD_ROW = [
  " 架空商事 ",
  "山田",
  "太郎",
  "taro@example.com",
  "03-0000-0000",
  "2024/4/1",
  "有効",
];

describe("convertRows", () => {
  it("マッピング案に従って行を変換する", () => {
    const result = convertRows(validPlan(), csv(GOOD_ROW));
    expect(result.errors).toEqual([]);
    expect(result.records).toEqual([
      {
        row: 1,
        record: {
          company_name: "架空商事",
          contact_name: "山田 太郎",
          email: "taro@example.com",
          phone_number: "03-0000-0000",
          address: null,
          registered_at: "2024-04-01",
          is_active: true,
        },
      },
    ]);
  });

  it("空のセルは empty_to_null で NULL になり、後ろの加工は実行されない", () => {
    const result = convertRows(
      validPlan(),
      csv(["架空商事", "", "", "  ", "", "", " "]),
    );
    expect(result.errors).toEqual([]);
    expect(result.records[0]?.record).toEqual({
      company_name: "架空商事",
      contact_name: null,
      email: null,
      phone_number: null,
      address: null,
      registered_at: null,
      is_active: null,
    });
  });

  it("concat は空の列を飛ばし、各値の前後の空白を除く", () => {
    const result = convertRows(
      validPlan(),
      csv(["A", " 山田 ", "", "", "", "", ""], ["B", "", "花子", "", "", "", ""]),
    );
    expect(result.records.map((r) => r.record.contact_name)).toEqual([
      "山田",
      "花子",
    ]);
  });

  it("empty_to_null がなければ空文字のまま残る", () => {
    const plan = withMapping("email", {
      target: "email",
      kind: "mapped",
      source: { op: "copy", column: "メール" },
      steps: [],
      reason: "",
    });
    const result = convertRows(plan, csv(["A", "", "", "", "", "", ""]));
    expect(result.records[0]?.record.email).toBe("");
  });

  it("加工は並べた順に実行する", () => {
    const untrimmed = withMapping("email", {
      target: "email",
      kind: "mapped",
      source: { op: "copy", column: "メール" },
      steps: [{ op: "empty_to_null" }, { op: "trim" }],
      reason: "",
    });
    const result = convertRows(untrimmed, csv(["A", "", "", "  ", "", "", ""]));
    expect(result.records[0]?.record.email).toBe("");
  });

  it("map_value で NULL に対応させられる", () => {
    const plan = withMapping("is_active", {
      target: "is_active",
      kind: "mapped",
      source: { op: "copy", column: "状態" },
      steps: [
        {
          op: "map_value",
          entries: [
            { from: "有効", to: "true" },
            { from: "無効", to: "false" },
            { from: "不明", to: null },
          ],
        },
      ],
      reason: "",
    });
    const result = convertRows(
      plan,
      csv(
        ["A", "", "", "", "", "", "無効"],
        ["B", "", "", "", "", "", "不明"],
      ),
    );
    expect(result.records.map((r) => r.record.is_active)).toEqual([false, null]);
  });

  it("エラーのある行を結果から除き、行番号と項目を返す", () => {
    const result = convertRows(
      validPlan(),
      csv(
        GOOD_ROW,
        ["B 社", "", "", "", "", "2024/02/30", "有効"],
        ["C 社", "", "", "", "", "", "休止"],
        GOOD_ROW,
      ),
    );
    expect(result.records.map((r) => r.row)).toEqual([1, 4]);
    expect(result.errors.map((e) => [e.row, e.target, e.code])).toEqual([
      [2, "registered_at", "date_format"],
      [3, "is_active", "unmatched_value"],
    ]);
  });

  it("1 つの行に複数のエラーがあればすべて返す", () => {
    const result = convertRows(
      validPlan(),
      csv(["", "", "", "", "", "4月1日", "休止"]),
    );
    expect(result.records).toEqual([]);
    expect(result.errors.map((e) => [e.target, e.code])).toEqual([
      ["company_name", "required"],
      ["registered_at", "date_format"],
      ["is_active", "unmatched_value"],
    ]);
  });

  it("company_name が空白だけなら trim のあと必須のエラーになる", () => {
    const result = convertRows(validPlan(), csv(["   ", "", "", "", "", "", ""]));
    expect(result.errors.map((e) => e.code)).toEqual(["required"]);
  });

  it("parse_date のあとに日付でない値へ変えるとエラーになる", () => {
    const plan = withMapping("registered_at", {
      target: "registered_at",
      kind: "mapped",
      source: { op: "copy", column: "登録日" },
      steps: [
        { op: "parse_date", format: "YYYY/MM/DD" },
        { op: "map_value", entries: [{ from: "2024-04-01", to: "年度初め" }] },
      ],
      reason: "",
    });
    const result = convertRows(plan, csv(GOOD_ROW));
    expect(result.errors.map((e) => e.code)).toEqual(["invalid_date"]);
  });

  it("検証を通らないマッピング案は実行しない", () => {
    const plan = withMapping("email", {
      target: "email",
      kind: "mapped",
      source: { op: "copy", column: "存在しない列" },
      steps: [],
      reason: "",
    });
    expect(() => convertRows(plan, csv(GOOD_ROW))).toThrow(/unknown_column/);
  });

  it("同じ入力と同じマッピング案から同じ結果を返す", () => {
    const input = csv(GOOD_ROW, ["", "", "", "", "", "x", "y"], GOOD_ROW);
    const first = convertRows(validPlan(), input);
    const second = convertRows(validPlan(), input);
    expect(second).toEqual(first);
    expect(toCsv(second.records)).toBe(toCsv(first.records));
  });
});

describe("toCsv", () => {
  it("移行先の 7 項目をスキーマの順に出力する", () => {
    const { records } = convertRows(
      validPlan(),
      csv(GOOD_ROW, ["B, Inc.", "", "", "", "", "", "無効"]),
    );
    expect(toCsv(records)).toBe(
      [
        "company_name,contact_name,email,phone_number,address,registered_at,is_active",
        "架空商事,山田 太郎,taro@example.com,03-0000-0000,,2024-04-01,true",
        '"B, Inc.",,,,,,false',
        "",
      ].join("\r\n"),
    );
  });

  it("行がなくてもヘッダーを出力する", () => {
    expect(toCsv([])).toBe(
      "company_name,contact_name,email,phone_number,address,registered_at,is_active\r\n",
    );
  });
});
