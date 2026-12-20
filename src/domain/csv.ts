import { z } from "zod";

/** rows の各行は headers と同じ長さで、同じ順に値を持つ。 */
export const ParsedCsvSchema = z.strictObject({
  headers: z.array(z.string()),
  rows: z.array(z.array(z.string())),
});
export type ParsedCsv = z.infer<typeof ParsedCsvSchema>;

// 画面（ブラウザ）からも参照するので、CSV パーサーに依存しない場所に置く。
export const MAX_CSV_BYTES = 1024 * 1024;
export const MAX_CSV_ROWS = 5000;
