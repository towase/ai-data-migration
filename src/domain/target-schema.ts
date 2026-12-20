export const TARGET_FIELD_NAMES = [
  "company_name",
  "contact_name",
  "email",
  "phone_number",
  "address",
  "registered_at",
  "is_active",
] as const;

export type TargetFieldName = (typeof TARGET_FIELD_NAMES)[number];

export type TargetFieldType = "string" | "date" | "boolean";

export type TargetField = {
  name: TargetFieldName;
  type: TargetFieldType;
  nullable: boolean;
};

export const TARGET_SCHEMA: Record<
  TargetFieldName,
  { type: TargetFieldType; nullable: boolean }
> = {
  company_name: { type: "string", nullable: false },
  contact_name: { type: "string", nullable: true },
  email: { type: "string", nullable: true },
  phone_number: { type: "string", nullable: true },
  address: { type: "string", nullable: true },
  registered_at: { type: "date", nullable: true },
  is_active: { type: "boolean", nullable: true },
};

export const TARGET_FIELDS: readonly TargetField[] = TARGET_FIELD_NAMES.map(
  (name) => ({ name, ...TARGET_SCHEMA[name] }),
);
