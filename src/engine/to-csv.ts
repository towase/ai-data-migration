import Papa from "papaparse";
import { TARGET_FIELD_NAMES } from "@/domain/target-schema";
import type { ConvertedRow, TargetValue } from "./convert";

function toCell(value: TargetValue): string {
  if (value === null) return "";
  return typeof value === "boolean" ? String(value) : value;
}

/** BOM のない UTF-8 で書き出す前提の文字列を返す。 */
export function toCsv(rows: readonly ConvertedRow[]): string {
  const body = Papa.unparse({
    fields: [...TARGET_FIELD_NAMES],
    data: rows.map(({ record }) =>
      TARGET_FIELD_NAMES.map((name) => toCell(record[name])),
    ),
  });
  // papaparse は行が 0 件のときだけ末尾に改行を付ける。行数によらず末尾を改行 1 つにそろえる。
  return body.replace(/(\r\n)+$/, "") + "\r\n";
}
