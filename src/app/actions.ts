"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { MAX_CSV_BYTES } from "@/engine/parse-csv";
import { getWorkflow } from "@/server/container";
import type { WorkflowResult } from "@/server/workflow";

export type ActionState = {
  error: { message: string; details: string[] } | null;
};

// 画面は workflow の操作を呼ぶだけにする。未承認の案で変換できないなどの規則は状態遷移が保証する。
function toState(result: WorkflowResult<unknown>): ActionState {
  if (result.ok) {
    refresh();
    return { error: null };
  }
  return {
    error: {
      message: result.error.message,
      details: result.error.issues.map((issue) => issue.message),
    },
  };
}

export async function uploadAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { error: { message: "CSV ファイルを選んでください。", details: [] } };
  }
  if (file.size > MAX_CSV_BYTES) {
    return {
      error: {
        message:
          "ファイルが 1MB を超えています。行を減らして、もう一度アップロードしてください。",
        details: [],
      },
    };
  }
  const result = getWorkflow().upload(
    file.name,
    new Uint8Array(await file.arrayBuffer()),
  );
  if (!result.ok) return toState(result);
  redirect(`/sessions/${result.value.id}`);
}

export async function proposeAction(id: string): Promise<ActionState> {
  return toState(await getWorkflow().propose(id));
}

export async function startManualAction(id: string): Promise<ActionState> {
  return toState(getWorkflow().startManual(id));
}

export async function approveAction(id: string): Promise<ActionState> {
  return toState(getWorkflow().approve(id));
}

export async function convertAction(id: string): Promise<ActionState> {
  return toState(getWorkflow().convert(id));
}

/** plan はブラウザから来る値なので unknown で受け、workflow が Zod で検証する。 */
export async function savePlanAction(id: string, plan: unknown): Promise<ActionState> {
  return toState(getWorkflow().editPlan(id, plan));
}
