import { z } from "zod";
import { TARGET_FIELD_NAMES } from "./target-schema";

// 未知のキーを黙って捨てると、LLM が返した余分な指示に気づけない。strictObject で拒否する。
// 共用体は discriminatedUnion でなく union で書く。前者は JSON Schema の oneOf になり、
// OpenAI の Structured Output で対応を確認できたのは anyOf（union の出力）だけのため。

export const DATE_FORMATS = [
  "YYYY-MM-DD",
  "YYYY/MM/DD",
  "YYYY.MM.DD",
  "YYYYMMDD",
  "YYYY年M月D日",
  "MM/DD/YYYY",
] as const;

export const DateFormatSchema = z.enum(DATE_FORMATS);
export type DateFormat = z.infer<typeof DateFormatSchema>;

export const SourceSchema = z.union([
  z.strictObject({ op: z.literal("copy"), column: z.string() }),
  z.strictObject({
    op: z.literal("concat"),
    columns: z.array(z.string()).min(2),
    separator: z.string(),
  }),
]);
export type Source = z.infer<typeof SourceSchema>;

export const MapValueEntrySchema = z.strictObject({
  from: z.string(),
  to: z.string().nullable(),
});

export const StepSchema = z.union([
  z.strictObject({ op: z.literal("trim") }),
  z.strictObject({ op: z.literal("empty_to_null") }),
  z.strictObject({ op: z.literal("parse_date"), format: DateFormatSchema }),
  z.strictObject({
    op: z.literal("map_value"),
    entries: z.array(MapValueEntrySchema).min(1),
  }),
]);
export type Step = z.infer<typeof StepSchema>;

const TargetFieldNameSchema = z.enum(TARGET_FIELD_NAMES);

export const FieldMappingSchema = z.union([
  z.strictObject({
    target: TargetFieldNameSchema,
    kind: z.literal("mapped"),
    source: SourceSchema,
    steps: z.array(StepSchema),
    reason: z.string(),
  }),
  z.strictObject({
    target: TargetFieldNameSchema,
    kind: z.literal("unmapped"),
    reason: z.string(),
  }),
]);
export type FieldMapping = z.infer<typeof FieldMappingSchema>;

export const MappingPlanSchema = z.strictObject({
  mappings: z.array(FieldMappingSchema),
});
export type MappingPlan = z.infer<typeof MappingPlanSchema>;
