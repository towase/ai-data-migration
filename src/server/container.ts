import { randomUUID } from "node:crypto";
import { resolveModel } from "@/llm/model";
import { proposeMapping } from "@/llm/propose";
import { createSessionStore, type SessionStore } from "./session-store";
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

// 開発サーバーはファイルを変えるたびにモジュールを読み直す。データベースの接続だけを globalThis に置き、
// 接続を作り直さないようにする。workflow まで置くと、提案の処理を直しても古いコードが動き続ける。
const globalForStore = globalThis as { __sessionStore?: SessionStore };

export function getWorkflow(): Workflow {
  const store = (globalForStore.__sessionStore ??= createSessionStore(
    process.env.DATABASE_PATH || "data/app.sqlite",
  ));
  return createWorkflow({
    store,
    proposer,
    now: () => new Date().toISOString(),
    newId: () => randomUUID(),
  });
}
