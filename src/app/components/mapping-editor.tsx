"use client";

import { useState, useTransition } from "react";
import {
  DATE_FORMATS,
  type DateFormat,
  type FieldMapping,
  type MappingPlan,
  type Source,
  type Step,
} from "@/domain/mapping";
import { TARGET_SCHEMA, type TargetFieldName } from "@/domain/target-schema";
import { savePlanAction, type ActionState } from "../actions";
import { ErrorMessage } from "./error-message";

type Props = {
  sessionId: string;
  plan: MappingPlan;
  headers: string[];
  /** 保存済みの案に対する意味の検証の結果。項目ごとに表示する。 */
  issues: { target: TargetFieldName | null; message: string }[];
  approved: boolean;
};

type Mapped = Extract<FieldMapping, { kind: "mapped" }>;
type SourceKind = "unmapped" | "copy" | "concat";

const STEP_LABELS: Record<Step["op"], string> = {
  trim: "trim（前後の空白を除く）",
  empty_to_null: "empty_to_null（空文字を NULL に）",
  parse_date: "parse_date（日付の書式を変換）",
  map_value: "map_value（対応表で変換）",
};

const TYPE_LABELS = { string: "文字列", date: "日付", boolean: "真偽値" };

const INPUT =
  "rounded border border-slate-300 bg-white px-2 py-1 text-sm disabled:bg-slate-100";
const SMALL_BUTTON =
  "rounded border border-slate-300 bg-white px-2 py-1 text-xs hover:bg-slate-100 disabled:opacity-40";

function newStep(op: Step["op"], target: TargetFieldName): Step {
  switch (op) {
    case "trim":
    case "empty_to_null":
      return { op };
    case "parse_date":
      return { op, format: "YYYY-MM-DD" };
    case "map_value":
      // 真偽値の項目で変換先を空文字にすると、そのままでは検証に通らない値になる
      return {
        op,
        entries: [
          { from: "", to: TARGET_SCHEMA[target].type === "boolean" ? "true" : "" },
        ],
      };
  }
}

function sourceKind(mapping: FieldMapping): SourceKind {
  return mapping.kind === "unmapped" ? "unmapped" : mapping.source.op;
}

export function MappingEditor({ sessionId, plan, headers, issues, approved }: Props) {
  const [draft, setDraft] = useState(plan);
  const [error, setError] = useState<ActionState["error"]>(null);
  const [pending, startTransition] = useTransition();
  const dirty = JSON.stringify(draft) !== JSON.stringify(plan);
  const firstHeader = headers[0] ?? "";

  function setMapping(target: TargetFieldName, next: FieldMapping) {
    setDraft({
      mappings: draft.mappings.map((m) => (m.target === target ? next : m)),
    });
  }

  function changeKind(mapping: FieldMapping, kind: SourceKind) {
    const { target, reason } = mapping;
    if (kind === "unmapped") {
      setMapping(target, { target, kind: "unmapped", reason });
      return;
    }
    const steps = mapping.kind === "mapped" ? mapping.steps : [];
    const current = mapping.kind === "mapped" ? mapping.source : null;
    const column =
      current?.op === "copy" ? current.column : (current?.columns[0] ?? firstHeader);
    const source: Source =
      kind === "copy"
        ? { op: "copy", column }
        : {
            op: "concat",
            columns:
              current?.op === "concat" ? current.columns : [column, firstHeader],
            separator: current?.op === "concat" ? current.separator : " ",
          };
    setMapping(target, { target, kind: "mapped", source, steps, reason });
  }

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await savePlanAction(sessionId, draft);
      setError(result.error);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {draft.mappings.map((mapping) => {
        const field = TARGET_SCHEMA[mapping.target];
        const fieldIssues = issues.filter((i) => i.target === mapping.target);
        return (
          <fieldset
            key={mapping.target}
            className="rounded-md border border-slate-200 bg-white p-4"
          >
            <legend className="px-1 text-sm font-semibold">
              <code>{mapping.target}</code>
              <span className="ml-2 font-normal text-slate-600">
                {TYPE_LABELS[field.type]}
                {field.nullable ? "・NULL 可" : "・必須"}
              </span>
            </legend>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label={`${mapping.target} の入力の取り方`}
                className={INPUT}
                value={sourceKind(mapping)}
                onChange={(e) => changeKind(mapping, e.target.value as SourceKind)}
              >
                <option value="unmapped">対応づけない</option>
                <option value="copy">copy（1 つの列を使う）</option>
                <option value="concat">concat（複数の列を結合）</option>
              </select>
              {mapping.kind === "mapped" && (
                <SourceEditor
                  mapping={mapping}
                  headers={headers}
                  onChange={(source) => setMapping(mapping.target, { ...mapping, source })}
                />
              )}
            </div>

            {mapping.kind === "mapped" && (
              <StepsEditor
                mapping={mapping}
                onChange={(steps) => setMapping(mapping.target, { ...mapping, steps })}
              />
            )}

            {mapping.reason !== "" && (
              <p className="mt-3 text-xs text-slate-600">理由: {mapping.reason}</p>
            )}
            {!dirty && fieldIssues.length > 0 && (
              <ul className="mt-3 list-disc pl-5 text-sm text-red-700">
                {fieldIssues.map((issue, i) => (
                  <li key={i}>{issue.message}</li>
                ))}
              </ul>
            )}
          </fieldset>
        );
      })}

      <div className="flex flex-col gap-2">
        {approved && dirty && (
          <p className="text-sm text-amber-800">
            保存すると承認が取り消されます。本変換の前に、もう一度承認が必要です。
          </p>
        )}
        <button
          type="button"
          onClick={save}
          disabled={!dirty || pending}
          className="self-start rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? "保存中…" : "保存してプレビューを更新"}
        </button>
        {dirty && !pending && (
          <p className="text-sm text-slate-600">
            未保存の変更があります。下のプレビューは保存済みの内容です。
          </p>
        )}
        <ErrorMessage error={error} />
      </div>
    </div>
  );
}

function ColumnSelect(props: {
  label: string;
  value: string;
  headers: string[];
  onChange: (column: string) => void;
}) {
  const known = props.headers.includes(props.value);
  return (
    <select
      aria-label={props.label}
      className={INPUT}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
    >
      {/* AI が CSV にない列名を返した場合も、黙って別の列に変えずにそのまま見せる */}
      {!known && <option value={props.value}>{props.value}（CSV にない列）</option>}
      {props.headers.map((header) => (
        <option key={header} value={header}>
          {header}
        </option>
      ))}
    </select>
  );
}

function SourceEditor(props: {
  mapping: Mapped;
  headers: string[];
  onChange: (source: Source) => void;
}) {
  const { mapping, headers, onChange } = props;
  const { source, target } = mapping;

  if (source.op === "copy") {
    return (
      <ColumnSelect
        label={`${target} に使う列`}
        value={source.column}
        headers={headers}
        onChange={(column) => onChange({ op: "copy", column })}
      />
    );
  }

  const setColumns = (columns: string[]) => onChange({ ...source, columns });
  return (
    <div className="flex flex-wrap items-center gap-2">
      {source.columns.map((column, i) => (
        <span key={i} className="flex items-center gap-1">
          <ColumnSelect
            label={`${target} に結合する列 ${i + 1}`}
            value={column}
            headers={headers}
            onChange={(next) =>
              setColumns(source.columns.map((c, j) => (j === i ? next : c)))
            }
          />
          <button
            type="button"
            className={SMALL_BUTTON}
            disabled={source.columns.length <= 2}
            onClick={() => setColumns(source.columns.filter((_, j) => j !== i))}
            aria-label={`${target} の列 ${i + 1} を外す`}
          >
            外す
          </button>
        </span>
      ))}
      <button
        type="button"
        className={SMALL_BUTTON}
        onClick={() => setColumns([...source.columns, headers[0] ?? ""])}
      >
        列を追加
      </button>
      <label className="flex items-center gap-1 text-sm">
        区切り
        <input
          className={`${INPUT} w-16`}
          value={source.separator}
          onChange={(e) => onChange({ ...source, separator: e.target.value })}
        />
      </label>
    </div>
  );
}

function StepsEditor(props: { mapping: Mapped; onChange: (steps: Step[]) => void }) {
  const { mapping, onChange } = props;
  const { steps, target } = mapping;
  const unused = (Object.keys(STEP_LABELS) as Step["op"][]).filter(
    (op) => !steps.some((s) => s.op === op),
  );
  const replace = (index: number, step: Step) =>
    onChange(steps.map((s, i) => (i === index ? step : s)));

  return (
    <div className="mt-3 flex flex-col gap-2">
      <p className="text-xs font-medium text-slate-600">加工（上から順に実行）</p>
      {steps.length === 0 && <p className="text-sm text-slate-500">加工なし</p>}
      <ol className="flex flex-col gap-2">
        {steps.map((step, i) => (
          <li key={step.op} className="rounded border border-slate-200 bg-slate-50 p-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm">
                {i + 1}. {STEP_LABELS[step.op]}
              </span>
              {step.op === "parse_date" && (
                <select
                  aria-label={`${target} の日付の書式`}
                  className={INPUT}
                  value={step.format}
                  onChange={(e) =>
                    replace(i, { op: "parse_date", format: e.target.value as DateFormat })
                  }
                >
                  {DATE_FORMATS.map((format) => (
                    <option key={format} value={format}>
                      {format}
                    </option>
                  ))}
                </select>
              )}
              <span className="ml-auto flex gap-1">
                <button
                  type="button"
                  className={SMALL_BUTTON}
                  disabled={i === 0}
                  onClick={() =>
                    onChange(
                      steps.map((s, j) =>
                        j === i - 1 ? step : j === i ? (steps[i - 1] ?? s) : s,
                      ),
                    )
                  }
                  aria-label={`${target} の ${step.op} を上へ`}
                >
                  上へ
                </button>
                <button
                  type="button"
                  className={SMALL_BUTTON}
                  onClick={() => onChange(steps.filter((_, j) => j !== i))}
                  aria-label={`${target} の ${step.op} を削除`}
                >
                  削除
                </button>
              </span>
            </div>
            {step.op === "map_value" && (
              <EntriesEditor
                target={target}
                entries={step.entries}
                onChange={(entries) => replace(i, { op: "map_value", entries })}
              />
            )}
          </li>
        ))}
      </ol>
      {unused.length > 0 && (
        <select
          aria-label={`${target} に加工を追加`}
          className={`${INPUT} self-start`}
          value=""
          onChange={(e) => {
            if (e.target.value !== "") {
              onChange([...steps, newStep(e.target.value as Step["op"], target)]);
            }
          }}
        >
          <option value="">加工を追加…</option>
          {unused.map((op) => (
            <option key={op} value={op}>
              {STEP_LABELS[op]}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

type Entry = { from: string; to: string | null };

function EntriesEditor(props: {
  target: TargetFieldName;
  entries: Entry[];
  onChange: (entries: Entry[]) => void;
}) {
  const { target, entries, onChange } = props;
  const isBoolean = TARGET_SCHEMA[target].type === "boolean";
  const replace = (index: number, entry: Entry) =>
    onChange(entries.map((e, i) => (i === index ? entry : e)));

  return (
    <div className="mt-2 flex flex-col gap-1">
      {entries.map((entry, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
          <input
            aria-label={`${target} の対応表 ${i + 1} 行目の変換元`}
            className={`${INPUT} w-40`}
            value={entry.from}
            placeholder="元の値"
            onChange={(e) => replace(i, { ...entry, from: e.target.value })}
          />
          <span aria-hidden>→</span>
          {isBoolean ? (
            <select
              aria-label={`${target} の対応表 ${i + 1} 行目の変換先`}
              className={INPUT}
              value={entry.to ?? "__null__"}
              onChange={(e) =>
                replace(i, {
                  ...entry,
                  to: e.target.value === "__null__" ? null : e.target.value,
                })
              }
            >
              {/* true / false 以外が保存されていたら、そのまま見せて直せるようにする */}
              {entry.to !== null && entry.to !== "true" && entry.to !== "false" && (
                <option value={entry.to}>{entry.to}（使えない値）</option>
              )}
              <option value="true">true</option>
              <option value="false">false</option>
              <option value="__null__">NULL</option>
            </select>
          ) : (
            <>
              <input
                aria-label={`${target} の対応表 ${i + 1} 行目の変換先`}
                className={`${INPUT} w-40`}
                value={entry.to ?? ""}
                disabled={entry.to === null}
                placeholder="変換後の値"
                onChange={(e) => replace(i, { ...entry, to: e.target.value })}
              />
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={entry.to === null}
                  onChange={(e) =>
                    replace(i, { ...entry, to: e.target.checked ? null : "" })
                  }
                />
                NULL
              </label>
            </>
          )}
          <button
            type="button"
            className={SMALL_BUTTON}
            disabled={entries.length <= 1}
            onClick={() => onChange(entries.filter((_, j) => j !== i))}
            aria-label={`${target} の対応表 ${i + 1} 行目を削除`}
          >
            削除
          </button>
        </div>
      ))}
      <button
        type="button"
        className={`${SMALL_BUTTON} self-start`}
        onClick={() => onChange([...entries, { from: "", to: isBoolean ? "true" : "" }])}
      >
        行を追加
      </button>
    </div>
  );
}
