import {
  APICallError,
  LoadAPIKeyError,
  NoObjectGeneratedError,
  Output,
  RetryError,
  generateText,
  type LanguageModel,
  type ModelMessage,
} from "ai";
import { MappingPlanSchema, type MappingPlan } from "@/domain/mapping";
import { validatePlan, type PlanIssue } from "@/domain/validate-plan";
import type { ParsedCsv } from "@/engine/parse-csv";
import {
  INSTRUCTIONS,
  buildProposalInput,
  buildRepairMessage,
  buildUserMessage,
} from "./prompt";

// 最初の提案と、検証の問題を添えた再提案 1 回。上限を決めて呼び出しの回数と費用を抑える。
export const MAX_ATTEMPTS = 2;

export type ProposalFailureCode =
  | "auth"
  | "api_error"
  | "rate_limited"
  | "timeout"
  | "refusal"
  | "truncated"
  | "invalid_output"
  | "invalid_plan";

export type ProposalFailure = {
  code: ProposalFailureCode;
  message: string;
  /** invalid_plan のときだけ、最後の提案に残った問題を持つ。 */
  issues: PlanIssue[];
};

export type ProposalResult =
  | { ok: true; plan: MappingPlan; attempts: number }
  | { ok: false; error: ProposalFailure; attempts: number };

export type ProposeOptions = {
  model: LanguageModel;
  csv: ParsedCsv;
  reasoning?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
  maxRetries?: number;
  /** 1 回の呼び出し（SDK の再試行を含む）を打ち切るまでの時間。 */
  timeoutMs?: number;
};

export const DEFAULT_TIMEOUT_MS = 60_000;

/**
 * LLM にマッピング案を提案させる。返す案は形の検証（Zod）と意味の検証（validatePlan）を通っている。
 * 失敗は例外にせず値で返す。呼び出し側が状態遷移（proposal_failed）に使うため。
 */
export async function proposeMapping({
  model,
  csv,
  reasoning = "low",
  maxRetries,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}: ProposeOptions): Promise<ProposalResult> {
  const messages: ModelMessage[] = [
    { role: "user", content: buildUserMessage(buildProposalInput(csv)) },
  ];
  let issues: PlanIssue[] = [];

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let plan: MappingPlan;
    try {
      const result = await generateText({
        model,
        instructions: INSTRUCTIONS,
        messages,
        output: Output.object({ schema: MappingPlanSchema }),
        reasoning,
        maxOutputTokens: 8000,
        maxRetries,
        // 上限がないと、応答が返らないときに画面が待ち続ける
        abortSignal: AbortSignal.timeout(timeoutMs),
      });
      plan = result.output;
    } catch (error) {
      const classified = classifyError(error);
      // 画面には次の操作だけを伝える。原因の調査に要る詳細はサーバーのログに残す。
      console.error(`[propose] ${classified.code}:`, describeError(error));
      return { ok: false, error: classified, attempts: attempt };
    }

    issues = validatePlan(plan, csv.headers);
    if (issues.length === 0) return { ok: true, plan, attempts: attempt };

    messages.push(
      { role: "assistant", content: JSON.stringify(plan) },
      { role: "user", content: buildRepairMessage(issues) },
    );
  }

  return {
    ok: false,
    attempts: MAX_ATTEMPTS,
    error: {
      code: "invalid_plan",
      message:
        "AI の提案が検証を通りませんでした。もう一度提案を実行してください。",
      issues,
    },
  };
}

function failure(code: ProposalFailureCode, message: string): ProposalFailure {
  return { code, message, issues: [] };
}

function describeError(error: unknown): string {
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  if (APICallError.isInstance(cause)) return `${cause.statusCode} ${cause.message}`;
  return cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause);
}

function isTimeout(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === "TimeoutError" || error.name === "AbortError") return true;
  return error.cause !== undefined && isTimeout(error.cause);
}

function classifyError(error: unknown): ProposalFailure {
  if (isTimeout(error)) {
    return failure(
      "timeout",
      "AI が時間内に応答しませんでした。もう一度提案を実行するか、手動でマッピングを設定してください。",
    );
  }
  if (RetryError.isInstance(error)) return classifyError(error.lastError);

  if (NoObjectGeneratedError.isInstance(error)) {
    if (error.finishReason === "content-filter") {
      return failure(
        "refusal",
        "AI がこの CSV の提案を拒否しました。CSV の内容を確かめるか、手動でマッピングを設定してください。",
      );
    }
    if (error.finishReason === "length") {
      return failure(
        "truncated",
        "AI の応答が途中で打ち切られました。もう一度提案を実行してください。",
      );
    }
    return failure(
      "invalid_output",
      "AI の応答が決められた形に合いませんでした。もう一度提案を実行してください。",
    );
  }

  if (
    LoadAPIKeyError.isInstance(error) ||
    (APICallError.isInstance(error) &&
      (error.statusCode === 401 || error.statusCode === 403))
  ) {
    return failure(
      "auth",
      "LLM の API キーが設定されていないか、無効です。.env.local の API キーを確かめて、サーバーを再起動してください。",
    );
  }

  if (APICallError.isInstance(error) && error.statusCode === 429) {
    return failure(
      "rate_limited",
      "LLM の API の利用上限に達しているか、利用残高がありません。プロバイダーの管理画面で利用状況を確かめてから、もう一度提案を実行してください。",
    );
  }

  return failure(
    "api_error",
    "LLM の API を呼び出せませんでした。しばらく待ってから、もう一度提案を実行してください。",
  );
}
