import Papa from "papaparse";
import type { ParsedCsv } from "@/domain/csv";

import { MAX_CSV_BYTES, MAX_CSV_ROWS } from "@/domain/csv";

export { MAX_CSV_BYTES, MAX_CSV_ROWS };

export type { ParsedCsv } from "@/domain/csv";

export type CsvErrorCode =
  | "too_large"
  | "not_utf8"
  | "malformed"
  | "no_header"
  | "empty_header"
  | "duplicate_header"
  | "column_count_mismatch"
  | "no_rows"
  | "too_many_rows";

export type CsvParseResult =
  | { ok: true; csv: ParsedCsv }
  | { ok: false; error: { code: CsvErrorCode; message: string } };

function fail(code: CsvErrorCode, message: string): CsvParseResult {
  return { ok: false, error: { code, message } };
}

export function parseCsv(bytes: Uint8Array): CsvParseResult {
  if (bytes.byteLength > MAX_CSV_BYTES) {
    return fail(
      "too_large",
      "ファイルが 1MB を超えています。行を減らして、もう一度アップロードしてください。",
    );
  }

  let text: string;
  try {
    // fatal を付けないと不正なバイトが U+FFFD に置き換わり、文字化けしたまま先へ進んでしまう。
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return fail(
      "not_utf8",
      "UTF-8 として読めません。UTF-8 で保存し直して、もう一度アップロードしてください。",
    );
  }

  const parsed = Papa.parse<string[]>(text, {
    delimiter: ",",
    header: false,
    skipEmptyLines: true,
  });
  if (parsed.errors.length > 0) {
    const first = parsed.errors[0];
    const line = first?.row === undefined ? "" : `（${first.row + 1} 行目付近）`;
    return fail(
      "malformed",
      `CSV を解析できません${line}。引用符の閉じ忘れがないか確かめて、もう一度アップロードしてください。`,
    );
  }

  const [headerRow, ...rows] = parsed.data;
  if (headerRow === undefined) {
    return fail(
      "no_header",
      "ファイルが空です。1 行目に列名のある CSV をアップロードしてください。",
    );
  }

  const headers = headerRow.map((h) => h.trim());
  if (headers.some((h) => h === "")) {
    return fail(
      "empty_header",
      "列名が空の列があります。1 行目のすべての列に名前を付けてください。",
    );
  }
  const duplicate = headers.find((h, i) => headers.indexOf(h) !== i);
  if (duplicate !== undefined) {
    return fail(
      "duplicate_header",
      `列名「${duplicate}」が重複しています。列名を別の名前にしてください。`,
    );
  }

  if (rows.length === 0) {
    return fail(
      "no_rows",
      "データの行がありません。1 行以上のデータがある CSV をアップロードしてください。",
    );
  }
  if (rows.length > MAX_CSV_ROWS) {
    return fail(
      "too_many_rows",
      `データが ${rows.length} 行あります。5,000 行以下に分けてアップロードしてください。`,
    );
  }

  // 列の数が合わない行は CSV 自体が壊れている兆候なので、行のエラーにせずファイルごと拒否する。
  const badIndex = rows.findIndex((row) => row.length !== headers.length);
  if (badIndex !== -1) {
    return fail(
      "column_count_mismatch",
      `データの ${badIndex + 1} 行目は列が ${rows[badIndex]?.length} 個で、ヘッダーの ${headers.length} 個と合いません。CSV を修正して、もう一度アップロードしてください。`,
    );
  }

  return { ok: true, csv: { headers, rows } };
}
