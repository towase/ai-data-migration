import { z } from "zod";

/** rows の各行は headers と同じ長さで、同じ順に値を持つ。 */
export const ParsedCsvSchema = z.strictObject({
  headers: z.array(z.string()),
  rows: z.array(z.array(z.string())),
});
export type ParsedCsv = z.infer<typeof ParsedCsvSchema>;
