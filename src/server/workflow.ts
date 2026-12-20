import { MappingPlanSchema, type MappingPlan } from "@/domain/mapping";
import {
  createSession,
  isApprovalCurrent,
  transition,
  type Session,
  type SessionEvent,
} from "@/domain/session";
import { validatePlan, type PlanIssue } from "@/domain/validate-plan";
import { convertRows, type ConversionResult } from "@/engine/convert";
import { parseCsv, type ParsedCsv } from "@/engine/parse-csv";
import { toCsv } from "@/engine/to-csv";
import type { SessionStore } from "./session-store";

/** LLM を呼ぶ処理の差し込み口。テストでは偽の関数を渡す。 */
export type Proposer = (csv: ParsedCsv) => Promise<
  | { ok: true; plan: MappingPlan }
  | { ok: false; error: { code: string; message: string } }
>;

export type WorkflowDeps = {
  store: SessionStore;
  proposer: Proposer;
  now: () => string;
  newId: () => string;
};

export type WorkflowError = {
  code: string;
  message: string;
  issues: PlanIssue[];
};

export type WorkflowResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: WorkflowError };

export type Preview = {
  /** 意味の検証で見つかった問題。1 件でもあれば変換は実行しない。 */
  issues: PlanIssue[];
  conversion: ConversionResult | null;
};

export type Workflow = ReturnType<typeof createWorkflow>;

function fail<T>(code: string, message: string, issues: PlanIssue[] = []): WorkflowResult<T> {
  return { ok: false, error: { code, message, issues } };
}

export function createWorkflow({ store, proposer, now, newId }: WorkflowDeps) {
  function load(id: string): WorkflowResult<Session> {
    let session: Session | null;
    try {
      session = store.get(id);
    } catch (error) {
      // 保存済みのデータが今のスキーマに合わない場合など。画面を壊さず、やり直し方を伝える。
      console.error(`[workflow] セッション ${id} を読めません:`, error);
      return fail(
        "unreadable_session",
        "保存されたセッションを読めませんでした。CSV をアップロードし直してください。",
      );
    }
    return session === null
      ? fail(
          "not_found",
          "セッションが見つかりません。CSV をアップロードし直してください。",
        )
      : { ok: true, value: session };
  }

  function apply(session: Session, event: SessionEvent): WorkflowResult<Session> {
    const result = transition(session, event, now());
    if (!result.ok) return { ok: false, error: result.error };
    store.save(result.session);
    return { ok: true, value: result.session };
  }

  function dispatch(id: string, event: SessionEvent): WorkflowResult<Session> {
    const loaded = load(id);
    return loaded.ok ? apply(loaded.value, event) : loaded;
  }

  return {
    get: load,

    upload(fileName: string, bytes: Uint8Array): WorkflowResult<Session> {
      const parsed = parseCsv(bytes);
      if (!parsed.ok) return fail(parsed.error.code, parsed.error.message);
      const session = createSession({
        id: newId(),
        fileName,
        csv: parsed.csv,
        now: now(),
      });
      store.save(session);
      return { ok: true, value: session };
    },

    async propose(id: string): Promise<WorkflowResult<Session>> {
      // LLM を呼ぶ前に proposing を保存する。同じセッションへの 2 回目の依頼を状態遷移で拒否するため。
      const started = dispatch(id, { type: "propose_started" });
      if (!started.ok) return started;

      let outcome: Awaited<ReturnType<Proposer>>;
      try {
        outcome = await proposer(started.value.csv);
      } catch {
        outcome = {
          ok: false,
          error: {
            code: "unexpected",
            message:
              "提案の途中で予期しないエラーが起きました。もう一度提案を実行してください。",
          },
        };
      }

      // 待っている間に時間切れとみなされ、別の依頼が始まっていたら、この結果は使わない。
      const current = load(id);
      if (!current.ok) return current;
      if (
        current.value.status !== "proposing" ||
        current.value.proposalStartedAt !== started.value.proposalStartedAt
      ) {
        return fail(
          "superseded",
          "この提案は、あとから始めた別の提案に置き換えられました。画面を読み込み直してください。",
        );
      }

      return apply(
        current.value,
        outcome.ok
          ? { type: "proposal_succeeded", plan: outcome.plan }
          : { type: "proposal_failed", error: outcome.error },
      );
    },

    startManual(id: string): WorkflowResult<Session> {
      return dispatch(id, { type: "manual_started" });
    },

    /** 形の検証だけを行って保存する。意味の検証は承認のときに行う。 */
    editPlan(id: string, input: unknown): WorkflowResult<Session> {
      const parsed = MappingPlanSchema.safeParse(input);
      if (!parsed.success) {
        return fail(
          "invalid_shape",
          "マッピングの形式が正しくありません。画面を読み込み直して、もう一度修正してください。",
        );
      }
      return dispatch(id, { type: "plan_edited", plan: parsed.data });
    },

    /** 状態を変えずに、現在の案で全件を変換した結果を返す。AI は呼ばない。 */
    preview(id: string): WorkflowResult<Preview> {
      const loaded = load(id);
      if (!loaded.ok) return loaded;
      const { plan, csv } = loaded.value;
      if (plan === null) {
        return fail(
          "no_plan",
          "マッピングがまだありません。AI に提案させるか、手動で作成してください。",
        );
      }
      const issues = validatePlan(plan, csv.headers);
      return {
        ok: true,
        value: {
          issues,
          conversion: issues.length === 0 ? convertRows(plan, csv) : null,
        },
      };
    },

    /** 本変換を実行したセッションの CSV を作り直して返す。状態は変えない（GET から呼ぶため）。 */
    exportCsv(id: string): WorkflowResult<{ fileName: string; csv: string }> {
      const loaded = load(id);
      if (!loaded.ok) return loaded;
      const session = loaded.value;
      if (
        session.status !== "converted" ||
        session.plan === null ||
        !isApprovalCurrent(session)
      ) {
        return fail(
          "not_converted",
          "まだ本変換を実行していません。承認して本変換を実行してから、ダウンロードしてください。",
        );
      }
      return {
        ok: true,
        value: {
          fileName: session.fileName,
          csv: toCsv(convertRows(session.plan, session.csv).records),
        },
      };
    },

    approve(id: string): WorkflowResult<Session> {
      return dispatch(id, { type: "approved" });
    },

    /**
     * 承認済みの案で全件を変換する。変換結果は保存せず、呼ばれるたびに元の CSV から作り直す。
     * 同じ入力と同じ案からは同じ結果になるので、保存したものと食い違う心配がない。
     */
    convert(
      id: string,
    ): WorkflowResult<{ session: Session; csv: string; conversion: ConversionResult }> {
      const converted = dispatch(id, { type: "converted" });
      if (!converted.ok) return converted;
      const session = converted.value;
      if (session.plan === null || !isApprovalCurrent(session)) {
        throw new Error("承認されていない案で変換しようとした");
      }
      const conversion = convertRows(session.plan, session.csv);
      return {
        ok: true,
        value: { session, csv: toCsv(conversion.records), conversion },
      };
    },
  };
}
