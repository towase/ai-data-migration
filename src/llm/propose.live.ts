import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { convertRows } from "@/engine/convert";
import { parseCsv } from "@/engine/parse-csv";
import { resolveModel } from "./model";
import { proposeMapping } from "./propose";

it("実際の API が架空の顧客 CSV に検証を通るマッピング案を返す", async () => {
  const parsed = parseCsv(readFileSync("fixtures/sample-customers.csv"));
  if (!parsed.ok) throw new Error(parsed.error.message);

  const result = await proposeMapping({ model: resolveModel(), csv: parsed.csv });
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);

  const converted = convertRows(result.plan, parsed.csv);
  console.log(`変換できた行: ${converted.records.length}、エラー: ${converted.errors.length}`);
  expect(converted.records.length).toBeGreaterThan(0);
});
