import { randomUUID } from "node:crypto";
import { resolveModel } from "@/llm/model";
import { proposeMapping } from "@/llm/propose";
import { createSessionStore } from "./session-store";
import { createWorkflow, type Proposer, type Workflow } from "./workflow";

const proposer: Proposer = async (csv) => {
  let model;
  try {
    model = resolveModel();
  } catch (error) {
    return {
      ok: false,
      error: {
        code: "config",
        message: error instanceof Error ? error.message : "LLM_MODEL の設定を確かめてください。",
      },
    };
  }
  const result = await proposeMapping({ model, csv });
  return result.ok
    ? { ok: true, plan: result.plan }
    : { ok: false, error: { code: result.error.code, message: result.error.message } };
};

// 開発サーバーはファイルを変えるたびにモジュールを読み直す。データベースの接続を作り直さないように globalThis に置く。
const globalForWorkflow = globalThis as { __workflow?: Workflow };

export function getWorkflow(): Workflow {
  return (globalForWorkflow.__workflow ??= createWorkflow({
    store: createSessionStore(process.env.DATABASE_PATH || "data/app.sqlite"),
    proposer,
    now: () => new Date().toISOString(),
    newId: () => randomUUID(),
  }));
}
