import { describe, expect, it } from "vitest";
import { MAX_CSV_BYTES, MAX_CSV_ROWS, parseCsv } from "./parse-csv";

const bytes = (text: string) => new TextEncoder().encode(text);

function errorCode(input: Uint8Array) {
  const result = parseCsv(input);
  return result.ok ? null : result.error.code;
}

describe("parseCsv", () => {
  it("ヘッダーと行に分ける", () => {
    const result = parseCsv(bytes("会社名,電話\n架空商事,03-0000-0000\n"));
    expect(result).toEqual({
      ok: true,
      csv: { headers: ["会社名", "電話"], rows: [["架空商事", "03-0000-0000"]] },
    });
  });

  it("引用符の中のカンマと改行を値として扱う", () => {
    const result = parseCsv(bytes('会社名,住所\n"架空, 商事","東京都\n千代田区"\n'));
    expect(result.ok && result.csv.rows).toEqual([
      ["架空, 商事", "東京都\n千代田区"],
    ]);
  });

  it("先頭の BOM を取り除き、列名の前後の空白を除く", () => {
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...bytes(" 会社名 ,電話\nA,1")]);
    const result = parseCsv(withBom);
    expect(result.ok && result.csv.headers).toEqual(["会社名", "電話"]);
  });

  it("空行を読み飛ばす", () => {
    const result = parseCsv(bytes("会社名\n\nA\n\nB\n"));
    expect(result.ok && result.csv.rows).toEqual([["A"], ["B"]]);
  });

  it("セルの値は加工しない", () => {
    const result = parseCsv(bytes("会社名,電話\n  A  ,\n"));
    expect(result.ok && result.csv.rows).toEqual([["  A  ", ""]]);
  });

  it("1MB を超えるファイルを拒否する", () => {
    expect(errorCode(new Uint8Array(MAX_CSV_BYTES + 1))).toBe("too_large");
  });

  it("UTF-8 として読めないファイルを拒否する", () => {
    // Shift_JIS の「会社」
    expect(errorCode(new Uint8Array([0x89, 0xef, 0x8e, 0xd0]))).toBe("not_utf8");
  });

  it("引用符が閉じていない CSV を拒否する", () => {
    expect(errorCode(bytes('会社名,電話\n"架空商事,1\n'))).toBe("malformed");
  });

  it("空のファイルを拒否する", () => {
    expect(errorCode(bytes(""))).toBe("no_header");
  });

  it("空の列名を拒否する", () => {
    expect(errorCode(bytes("会社名,,電話\nA,B,C\n"))).toBe("empty_header");
  });

  it("重複した列名を拒否する", () => {
    expect(errorCode(bytes("会社名,電話,会社名\nA,B,C\n"))).toBe("duplicate_header");
  });

  it("データの行がないファイルを拒否する", () => {
    expect(errorCode(bytes("会社名,電話\n"))).toBe("no_rows");
  });

  it("5,000 行を超えるファイルを拒否する", () => {
    const text = "c\n" + "a\n".repeat(MAX_CSV_ROWS + 1);
    expect(errorCode(bytes(text))).toBe("too_many_rows");
  });

  it("5,000 行ちょうどは受け付ける", () => {
    const text = "c\n" + "a\n".repeat(MAX_CSV_ROWS);
    expect(parseCsv(bytes(text)).ok).toBe(true);
  });

  it("列の数が合わない行があればファイルを拒否し、行番号を伝える", () => {
    const result = parseCsv(bytes("会社名,電話\nA,1\nB\n"));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("column_count_mismatch");
      expect(result.error.message).toContain("データの 2 行目");
    }
  });
});
