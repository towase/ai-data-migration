import { z } from "zod";
import { ParsedCsvSchema, type ParsedCsv } from "./csv";
import { MappingPlanSchema, type MappingPlan } from "./mapping";
import { hashPlan } from "./plan-hash";
import { TARGET_FIELD_NAMES } from "./target-schema";
import { validatePlan, type PlanIssue } from "./validate-plan";

export const SESSION_STATUSES = [
  "uploaded",
  "proposing",
  "proposal_failed",
  "draft",
  "approved",
  "converted",
] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const SessionSchema = z.strictObject({
  id: z.string(),
  status: z.enum(SESSION_STATUSES),
  fileName: z.string(),
  csv: ParsedCsvSchema,
  plan: MappingPlanSchema.nullable(),
  proposalStartedAt: z.string().nullable(),
  proposalError: z
    .strictObject({ code: z.string(), message: z.string() })
    .nullable(),
  // 「承認済み」のフラグは持たない。承認した案のハッシュを持ち、現在の案と比べる。
  // フラグだと、案を変えたときに戻し忘れる余地が残る。
  approval: z
    .strictObject({ planHash: z.string(), approvedAt: z.string() })
    .nullable(),
  convertedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Session = z.infer<typeof SessionSchema>;

export type SessionEvent =
  | { type: "propose_started" }
  | { type: "proposal_succeeded"; plan: MappingPlan }
  | { type: "proposal_failed"; error: { code: string; message: string } }
  | { type: "manual_started" }
  | { type: "plan_edited"; plan: MappingPlan }
  | { type: "approved" }
  | { type: "converted" };

export type TransitionErrorCode =
  | "invalid_transition"
  | "proposal_in_progress"
  | "invalid_plan"
  | "approval_mismatch";

export type TransitionResult =
  | { ok: true; session: Session }
  | {
      ok: false;
      error: { code: TransitionErrorCode; message: string; issues: PlanIssue[] };
    };

/** これを過ぎた proposing は、サーバーの停止などで結果が返らなかったとみなす。 */
export const PROPOSAL_TIMEOUT_MS = 2 * 60 * 1000;

const NEXT_ACTIONS: Record<SessionStatus, string> = {
  uploaded: "AI に提案させる",
  proposing: "提案が終わるまで待つ",
  proposal_failed: "提案をやり直す、手動でマッピングを作る",
  draft: "マッピングを修正する、承認する、提案をやり直す",
  approved: "本変換を実行する、マッピングを修正する",
  converted: "変換結果をダウンロードする、マッピングを修正する",
};

export function createSession(input: {
  id: string;
  fileName: string;
  csv: ParsedCsv;
  now: string;
}): Session {
  return {
    id: input.id,
    status: "uploaded",
    fileName: input.fileName,
    csv: input.csv,
    plan: null,
    proposalStartedAt: null,
    proposalError: null,
    approval: null,
    convertedAt: null,
    createdAt: input.now,
    updatedAt: input.now,
  };
}

export function emptyPlan(): MappingPlan {
  return {
    mappings: TARGET_FIELD_NAMES.map((target) => ({
      target,
      kind: "unmapped",
      reason: "",
    })),
  };
}

/** 現在の案が承認されたものと同じか。承認後に案が変わっていれば false。 */
export function isApprovalCurrent(session: Session): boolean {
  return (
    session.plan !== null &&
    session.approval !== null &&
    session.approval.planHash === hashPlan(session.plan)
  );
}

function fail(
  code: TransitionErrorCode,
  message: string,
  issues: PlanIssue[] = [],
): TransitionResult {
  return { ok: false, error: { code, message, issues } };
}

function notAllowed(session: Session): TransitionResult {
  return fail(
    "invalid_transition",
    `いまの状態（${session.status}）ではこの操作はできません。できる操作: ${NEXT_ACTIONS[session.status]}`,
  );
}

/**
 * 現在のセッションと操作から次のセッションを返す。保存も LLM の呼び出しも行わない。
 * 時刻は引数で受け取る。同じ入力から同じ結果を得て、テストできるようにするため。
 */
export function transition(
  session: Session,
  event: SessionEvent,
  now: string,
): TransitionResult {
  const next = (changes: Partial<Session>): TransitionResult => ({
    ok: true,
    session: { ...session, ...changes, updatedAt: now },
  });
  const { status } = session;

  switch (event.type) {
    case "propose_started": {
      if (status === "proposing") {
        const startedAt = Date.parse(session.proposalStartedAt ?? "");
        const stale = !(Date.parse(now) - startedAt < PROPOSAL_TIMEOUT_MS);
        if (!stale) {
          return fail(
            "proposal_in_progress",
            "AI が提案を作成中です。終わるまで待ってください。2 分たっても終わらない場合は、もう一度実行できます。",
          );
        }
      } else if (
        status !== "uploaded" &&
        status !== "proposal_failed" &&
        status !== "draft"
      ) {
        return notAllowed(session);
      }
      return next({
        status: "proposing",
        proposalStartedAt: now,
        proposalError: null,
        approval: null,
        convertedAt: null,
      });
    }

    case "proposal_succeeded":
      if (status !== "proposing") return notAllowed(session);
      return next({ status: "draft", plan: event.plan, proposalStartedAt: null });

    case "proposal_failed":
      if (status !== "proposing") return notAllowed(session);
      return next({
        status: "proposal_failed",
        proposalError: event.error,
        proposalStartedAt: null,
      });

    case "manual_started":
      if (status !== "proposal_failed") return notAllowed(session);
      // 提案をやり直す前に人間が直していた案があれば、それを捨てずに続きから始める。
      return next({ status: "draft", plan: session.plan ?? emptyPlan() });

    case "plan_edited":
      if (status !== "draft" && status !== "approved" && status !== "converted") {
        return notAllowed(session);
      }
      return next({
        status: "draft",
        plan: event.plan,
        approval: null,
        convertedAt: null,
      });

    case "approved": {
      if (status !== "draft" || session.plan === null) return notAllowed(session);
      const issues = validatePlan(session.plan, session.csv.headers);
      if (issues.length > 0) {
        return fail(
          "invalid_plan",
          "マッピングに問題があるため承認できません。問題を直してから承認してください。",
          issues,
        );
      }
      return next({
        status: "approved",
        approval: { planHash: hashPlan(session.plan), approvedAt: now },
      });
    }

    case "converted": {
      if ((status !== "approved" && status !== "converted") || session.plan === null) {
        return notAllowed(session);
      }
      // 状態だけを信用せず、承認した案と現在の案が同じことを毎回確かめる。
      if (!isApprovalCurrent(session)) {
        return fail(
          "approval_mismatch",
          "承認後にマッピングが変更されています。内容を確認して、もう一度承認してください。",
        );
      }
      const issues = validatePlan(session.plan, session.csv.headers);
      if (issues.length > 0) {
        return fail(
          "invalid_plan",
          "マッピングに問題があるため変換できません。問題を直して、もう一度承認してください。",
          issues,
        );
      }
      return next({ status: "converted", convertedAt: now });
    }
  }
}
