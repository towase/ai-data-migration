import { describe, expect, it } from "vitest";
import { isIsoDate, parseDate } from "./parse-date";

describe("parseDate", () => {
  it.each([
    ["2024-04-01", "YYYY-MM-DD", "2024-04-01"],
    ["2024/4/1", "YYYY/MM/DD", "2024-04-01"],
    ["2024/04/01", "YYYY/MM/DD", "2024-04-01"],
    ["2024.12.31", "YYYY.MM.DD", "2024-12-31"],
    ["20240401", "YYYYMMDD", "2024-04-01"],
    ["2024年4月1日", "YYYY年M月D日", "2024-04-01"],
    ["4/1/2024", "MM/DD/YYYY", "2024-04-01"],
    ["12/31/2024", "MM/DD/YYYY", "2024-12-31"],
    ["2024-02-29", "YYYY-MM-DD", "2024-02-29"],
    ["2000-02-29", "YYYY-MM-DD", "2000-02-29"],
  ] as const)("%s を %s として読むと %s", (value, format, expected) => {
    expect(parseDate(value, format)).toBe(expected);
  });

  it.each([
    ["2024/04/01", "YYYY-MM-DD"],
    ["2024-02-30", "YYYY-MM-DD"],
    ["2023-02-29", "YYYY-MM-DD"],
    ["1900-02-29", "YYYY-MM-DD"],
    ["2024-13-01", "YYYY-MM-DD"],
    ["2024-04-31", "YYYY-MM-DD"],
    ["2024-00-10", "YYYY-MM-DD"],
    ["2024-04-01 10:00", "YYYY-MM-DD"],
    ["2024041", "YYYYMMDD"],
    ["13/01/2024", "MM/DD/YYYY"],
    ["２０２４-04-01", "YYYY-MM-DD"],
    ["", "YYYY-MM-DD"],
  ] as const)("%s は %s として読めない", (value, format) => {
    expect(parseDate(value, format)).toBeNull();
  });
});

describe("isIsoDate", () => {
  it("ゼロ埋めした実在の日付だけを受け入れる", () => {
    expect(isIsoDate("2024-04-01")).toBe(true);
    expect(isIsoDate("2024-4-1")).toBe(false);
    expect(isIsoDate("2024-02-30")).toBe(false);
  });
});
