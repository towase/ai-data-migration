import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { FieldMapping } from "@/domain/mapping";
import type { Session, SessionStatus } from "@/domain/session";
import { TARGET_FIELD_NAMES, type TargetFieldName } from "@/domain/target-schema";
import type { ConversionResult, TargetValue } from "@/engine/convert";
import { getWorkflow } from "@/server/container";
import {
  approveAction,
  convertAction,
  proposeAction,
  startManualAction,
} from "../../actions";
import { ActionButton } from "../../components/action-button";
import { MappingEditor } from "../../components/mapping-editor";

const SOURCE_PREVIEW_ROWS = 5;
const PREVIEW_ROWS = 20;
const MAX_ERRORS_SHOWN = 50;

const STATUS_LABELS: Record<SessionStatus, string> = {
  uploaded: "アップロード済み",
  proposing: "AI が提案を作成中",
  proposal_failed: "提案に失敗",
  draft: "未承認",
  approved: "承認済み",
  converted: "変換済み",
};

type Params = Promise<{ id: string }>;

export default function SessionPage({ params }: { params: Params }) {
  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-10">
      <Link href="/" className="text-sm text-indigo-700 underline">
        別の CSV をアップロードする
      </Link>
      {/* セッションはリクエストごとに読むので、静的に描ける枠の内側で待つ */}
      <Suspense fallback={<p className="text-slate-600">読み込み中…</p>}>
        <SessionView params={params} />
      </Suspense>
    </main>
  );
}

async function SessionView({ params }: { params: Params }) {
  const { id } = await params;
  const workflow = getWorkflow();
  const loaded = workflow.get(id);
  if (!loaded.ok) {
    if (loaded.error.code === "not_found") notFound();
    return (
      <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        {loaded.error.message}
      </p>
    );
  }
  const session = loaded.value;
  const preview = session.plan === null ? null : workflow.preview(id);
  const issues = preview?.ok ? preview.value.issues : [];
  const conversion = preview?.ok ? preview.value.conversion : null;
  const isApproved = session.status === "approved" || session.status === "converted";

  return (
    <>
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{session.fileName}</h1>
        <span className="rounded-full bg-slate-200 px-3 py-1 text-sm font-medium">
          {STATUS_LABELS[session.status]}
        </span>
      </header>

      <Section title="1. 元データ">
        <p className="text-sm text-slate-600">
          {session.csv.rows.length.toLocaleString("ja-JP")} 行、
          {session.csv.headers.length} 列。先頭の {SOURCE_PREVIEW_ROWS} 行を表示しています。
        </p>
        <Table
          headers={session.csv.headers}
          rows={session.csv.rows.slice(0, SOURCE_PREVIEW_ROWS)}
        />
      </Section>

      <Section title="2. マッピング">
        <ProposalControls session={session} />
        {session.plan !== null && session.status !== "proposing" && (
          <MappingEditor
            // 保存や再提案でサーバーの案が変わったら、編集中の状態を作り直す
            key={JSON.stringify(session.plan)}
            sessionId={id}
            plan={session.plan}
            headers={session.csv.headers}
            issues={issues.map(({ target, message }) => ({ target, message }))}
            approved={isApproved}
          />
        )}
      </Section>

      {session.plan !== null && session.status !== "proposing" && (
        <Section title="3. 変換プレビュー">
          {conversion === null ? (
            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <p>マッピングに問題があるため、プレビューを作れません。問題を直して保存してください。</p>
              <ul className="mt-1 list-disc pl-5">
                {issues.map((issue, i) => (
                  <li key={i}>{issue.message}</li>
                ))}
              </ul>
            </div>
          ) : (
            <PreviewView session={session} conversion={conversion} />
          )}
        </Section>
      )}

      {session.plan !== null && session.status !== "proposing" && (
        <Section title="4. 承認と本変換">
          <ApprovalControls
            session={session}
            canApprove={conversion !== null}
            errorRowCount={
              conversion === null ? 0 : new Set(conversion.errors.map((e) => e.row)).size
            }
          />
        </Section>
      )}
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-6">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Table({ headers, rows }: { headers: string[]; rows: string[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full border-collapse text-sm">
        <thead>
          <tr>
            {headers.map((header) => (
              <th
                key={header}
                className="border-b border-slate-300 bg-slate-50 px-3 py-2 text-left font-medium whitespace-nowrap"
              >
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j} className="border-b border-slate-200 px-3 py-2 whitespace-nowrap">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ProposalControls({ session }: { session: Session }) {
  const propose = proposeAction.bind(null, session.id);
  switch (session.status) {
    case "uploaded":
      return (
        <ActionButton
          action={propose}
          label="AI に提案させる"
          pendingLabel="AI が提案を作成中…（数十秒かかることがあります）"
        />
      );
    case "proposing":
      return (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-slate-700">
            AI が提案を作成中です。しばらくしてからページを読み込み直してください。2
            分たっても終わらない場合は、もう一度実行できます。
          </p>
          <ActionButton
            action={propose}
            label="もう一度 AI に提案させる"
            pendingLabel="AI が提案を作成中…"
            variant="secondary"
          />
        </div>
      );
    case "proposal_failed":
      return (
        <div className="flex flex-col gap-3">
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
          >
            {session.proposalError?.message ?? "提案に失敗しました。"}
          </div>
          <div className="flex flex-wrap gap-3">
            <ActionButton
              action={propose}
              label="もう一度 AI に提案させる"
              pendingLabel="AI が提案を作成中…"
            />
            <ActionButton
              action={startManualAction.bind(null, session.id)}
              label="手動でマッピングを作る"
              pendingLabel="準備中…"
              variant="secondary"
            />
          </div>
        </div>
      );
    case "draft":
      return (
        <ActionButton
          action={propose}
          label="AI に提案し直させる（いまのマッピングは置き換わります）"
          pendingLabel="AI が提案を作成中…"
          variant="secondary"
        />
      );
    case "approved":
    case "converted":
      return null;
  }
}

/** 変換前の値。どの列から来たかを変換後の値と並べて見せるために使う。 */
function sourceText(mapping: FieldMapping, session: Session, row: string[]): string | null {
  if (mapping.kind === "unmapped") return null;
  const cell = (column: string) => row[session.csv.headers.indexOf(column)] ?? "";
  return mapping.source.op === "copy"
    ? cell(mapping.source.column)
    : mapping.source.columns.map(cell).join(" + ");
}

function ValueCell({ value }: { value: TargetValue }) {
  if (value === null) {
    return <span className="rounded bg-slate-200 px-1 text-xs text-slate-700">NULL</span>;
  }
  if (value === "") return <span className="text-slate-500">（空文字）</span>;
  return <span>{String(value)}</span>;
}

function PreviewView({
  session,
  conversion,
}: {
  session: Session;
  conversion: ConversionResult;
}) {
  const plan = session.plan;
  if (plan === null) return null;
  const total = session.csv.rows.length;
  const errorRows = new Set(conversion.errors.map((e) => e.row));
  const recordByRow = new Map(conversion.records.map((r) => [r.row, r.record]));
  const mappingByTarget = new Map(plan.mappings.map((m) => [m.target, m]));
  const errorAt = (row: number, target: TargetFieldName) =>
    conversion.errors.find((e) => e.row === row && e.target === target);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">
        全 {total.toLocaleString("ja-JP")} 行のうち、変換できる行は{" "}
        <strong>{conversion.records.length.toLocaleString("ja-JP")}</strong> 行、エラーの行は{" "}
        <strong className={errorRows.size > 0 ? "text-red-700" : ""}>
          {errorRows.size.toLocaleString("ja-JP")}
        </strong>{" "}
        行です。エラーの行は出力の CSV に含まれません。
      </p>

      <div className="overflow-x-auto">
        <table className="min-w-full border-collapse text-sm">
          <caption className="pb-2 text-left text-xs text-slate-600">
            先頭の {Math.min(PREVIEW_ROWS, total)} 行。各セルの上段が変換後、下段が変換前の値です。
          </caption>
          <thead>
            <tr>
              <th className="border-b border-slate-300 bg-slate-50 px-3 py-2 text-left font-medium">
                行
              </th>
              {TARGET_FIELD_NAMES.map((name) => (
                <th
                  key={name}
                  className="border-b border-slate-300 bg-slate-50 px-3 py-2 text-left font-medium whitespace-nowrap"
                >
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {session.csv.rows.slice(0, PREVIEW_ROWS).map((row, i) => {
              const rowNumber = i + 1;
              const record = recordByRow.get(rowNumber);
              return (
                <tr key={rowNumber} className={errorRows.has(rowNumber) ? "bg-red-50" : ""}>
                  <td className="border-b border-slate-200 px-3 py-2 align-top">
                    {rowNumber}
                    {errorRows.has(rowNumber) && (
                      <span className="ml-1 text-xs text-red-700">エラー</span>
                    )}
                  </td>
                  {TARGET_FIELD_NAMES.map((name) => {
                    const mapping = mappingByTarget.get(name);
                    const before = mapping ? sourceText(mapping, session, row) : null;
                    const error = errorAt(rowNumber, name);
                    return (
                      <td
                        key={name}
                        className="border-b border-slate-200 px-3 py-2 align-top whitespace-nowrap"
                      >
                        <div>
                          {error ? (
                            <span className="text-red-700">変換できません</span>
                          ) : record ? (
                            <ValueCell value={record[name]} />
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500">
                          {before === null ? "（対応づけなし）" : before === "" ? "（空）" : before}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {conversion.errors.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">
            エラー（{conversion.errors.length.toLocaleString("ja-JP")} 件
            {conversion.errors.length > MAX_ERRORS_SHOWN && `のうち先頭の ${MAX_ERRORS_SHOWN} 件`}）
          </h3>
          <div className="overflow-x-auto">
            <table className="min-w-full border-collapse text-sm">
              <thead>
                <tr>
                  {["行", "項目", "理由"].map((label) => (
                    <th
                      key={label}
                      className="border-b border-slate-300 bg-slate-50 px-3 py-2 text-left font-medium"
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {conversion.errors.slice(0, MAX_ERRORS_SHOWN).map((error, i) => (
                  <tr key={i}>
                    <td className="border-b border-slate-200 px-3 py-2">{error.row}</td>
                    <td className="border-b border-slate-200 px-3 py-2">
                      <code>{error.target}</code>
                    </td>
                    <td className="border-b border-slate-200 px-3 py-2">{error.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function ApprovalControls({
  session,
  canApprove,
  errorRowCount,
}: {
  session: Session;
  canApprove: boolean;
  errorRowCount: number;
}) {
  const approvedAt = session.approval
    ? new Date(session.approval.approvedAt).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })
    : null;

  if (session.status === "draft") {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-slate-700">
          マッピングと変換プレビューを確認してから承認してください。承認したマッピングでだけ本変換を実行できます。
          {errorRowCount > 0 &&
            ` いまのマッピングでは ${errorRowCount.toLocaleString("ja-JP")} 行がエラーになり、出力から除かれます。`}
        </p>
        <ActionButton
          action={approveAction.bind(null, session.id)}
          label="このマッピングを承認する"
          pendingLabel="承認中…"
          disabled={!canApprove}
        />
        {!canApprove && (
          <p className="text-sm text-slate-600">
            マッピングの問題を直して保存すると、承認できるようになります。
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-slate-700">
        {approvedAt} に承認しました。マッピングを変更すると承認は取り消されます。
      </p>
      <ActionButton
        action={convertAction.bind(null, session.id)}
        label={session.status === "converted" ? "本変換をもう一度実行する" : "本変換を実行する"}
        pendingLabel="変換中…"
      />
      {session.status === "converted" && (
        <a
          href={`/sessions/${session.id}/download`}
          className="self-start rounded-md border border-indigo-600 px-4 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50"
        >
          変換結果の CSV をダウンロード
        </a>
      )}
    </div>
  );
}
