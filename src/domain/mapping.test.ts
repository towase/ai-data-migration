import { describe, expect, it } from "vitest";
import { validPlan } from "./fixtures";
import { MappingPlanSchema, StepSchema, SourceSchema } from "./mapping";

describe("MappingPlanSchema", () => {
  it("正しい形のマッピング案を受け入れ、内容を変えない", () => {
    const plan = validPlan();
    expect(MappingPlanSchema.parse(plan)).toEqual(plan);
  });

  it("移行先にない項目名を拒否する", () => {
    const result = MappingPlanSchema.safeParse({
      mappings: [{ target: "fax", kind: "unmapped", reason: "" }],
    });
    expect(result.success).toBe(false);
  });

  it("定義にないキーを拒否する", () => {
    const result = MappingPlanSchema.safeParse({
      mappings: [
        {
          target: "address",
          kind: "unmapped",
          reason: "",
          code: "row => row.x",
        },
      ],
    });
    expect(result.success).toBe(false);
  });

  it("mapped には source と steps が必要", () => {
    const result = MappingPlanSchema.safeParse({
      mappings: [{ target: "email", kind: "mapped", reason: "" }],
    });
    expect(result.success).toBe(false);
  });
});

describe("SourceSchema", () => {
  it("concat の列が 1 つだけなら拒否する", () => {
    const result = SourceSchema.safeParse({
      op: "concat",
      columns: ["姓"],
      separator: " ",
    });
    expect(result.success).toBe(false);
  });
});

describe("StepSchema", () => {
  it("定義にない操作を拒否する", () => {
    expect(StepSchema.safeParse({ op: "eval", code: "1+1" }).success).toBe(
      false,
    );
  });

  it("選択肢にない日付の書式を拒否する", () => {
    expect(
      StepSchema.safeParse({ op: "parse_date", format: "DD-MM-YYYY" }).success,
    ).toBe(false);
  });

  it("map_value の対応表が空なら拒否する", () => {
    expect(StepSchema.safeParse({ op: "map_value", entries: [] }).success).toBe(
      false,
    );
  });

  it("map_value の変換先に NULL を指定できる", () => {
    expect(
      StepSchema.safeParse({
        op: "map_value",
        entries: [{ from: "不明", to: null }],
      }).success,
    ).toBe(true);
  });

  it("map_value の変換先に真偽値は指定できない", () => {
    expect(
      StepSchema.safeParse({
        op: "map_value",
        entries: [{ from: "有効", to: true }],
      }).success,
    ).toBe(false);
  });
});
