import { describe, expect, it, vi } from "vitest";
import { validPlan } from "@/domain/fixtures";
import { emptyPlan } from "@/domain/session";
import { createSessionStore } from "./session-store";
import { createWorkflow, type Proposer } from "./workflow";

const CSV = new TextEncoder().encode(
  [
    "会社名,姓,名,メール,電話,登録日,状態",
    "架空商事,山田,太郎,taro@example.com,03-0000-0000,2024/4/1,有効",
    "サンプル工業,,,,,2024/02/30,有効",
    "テスト物産,佐藤,花子,,,,無効",
  ].join("\n"),
);

const okProposer: Proposer = async () => ({ ok: true, plan: validPlan() });

function setup(proposer: Proposer = okProposer) {
  let tick = 0;
  let id = 0;
  const store = createSessionStore(":memory:");
  const workflow = createWorkflow({
    store,
    proposer,
    now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)).toISOString(),
    newId: () => `s${++id}`,
  });
  return { store, workflow };
}

function uploaded(workflow: ReturnType<typeof setup>["workflow"]) {
  const result = workflow.upload("customers.csv", CSV);
  if (!result.ok) throw new Error(result.error.message);
  return result.value.id;
}

describe("workflow", () => {
  it("アップロード、提案、プレビュー、承認、本変換の順に進む", async () => {
    const { workflow } = setup();
    const id = uploaded(workflow);

    const proposed = await workflow.propose(id);
    expect(proposed.ok && proposed.value.status).toBe("draft");

    const preview = workflow.preview(id);
    expect(preview.ok && preview.value.conversion?.records.length).toBe(2);
    expect(preview.ok && preview.value.conversion?.errors.map((e) => e.row)).toEqual([2]);

    expect(workflow.approve(id).ok).toBe(true);

    const converted = workflow.convert(id);
    expect(converted.ok).toBe(true);
    if (converted.ok) {
      expect(converted.value.session.status).toBe("converted");
      expect(converted.value.csv).toBe(
        [
          "company_name,contact_name,email,phone_number,address,registered_at,is_active",
          "架空商事,山田 太郎,taro@example.com,03-0000-0000,,2024-04-01,true",
          "テスト物産,佐藤 花子,,,,,false",
          "",
        ].join("\r\n"),
      );
    }
  });

  it("壊れた CSV はセッションを作らずに拒否する", () => {
    const { workflow } = setup();
    const result = workflow.upload("x.csv", new TextEncoder().encode("a,b\n1\n"));
    expect(!result.ok && result.error.code).toBe("column_count_mismatch");
  });

  it("承認していない案では本変換を実行できない", async () => {
    const { workflow } = setup();
    const id = uploaded(workflow);
    await workflow.propose(id);
    const result = workflow.convert(id);
    expect(!result.ok && result.error.code).toBe("invalid_transition");
  });

  it("承認後に案を変更すると、再承認するまで本変換を実行できない", async () => {
    const { workflow } = setup();
    const id = uploaded(workflow);
    await workflow.propose(id);
    workflow.approve(id);

    const edited = validPlan();
    edited.mappings[4] = {
      target: "address",
      kind: "mapped",
      source: { op: "copy", column: "電話" },
      steps: [],
      reason: "",
    };
    expect(workflow.editPlan(id, edited).ok).toBe(true);
    expect(workflow.convert(id).ok).toBe(false);

    expect(workflow.approve(id).ok).toBe(true);
    expect(workflow.convert(id).ok).toBe(true);
  });

  it("本変換を繰り返しても同じ CSV を返す", async () => {
    const { workflow } = setup();
    const id = uploaded(workflow);
    await workflow.propose(id);
    workflow.approve(id);
    const first = workflow.convert(id);
    const second = workflow.convert(id);
    expect(first.ok && second.ok && second.value.csv === first.value.csv).toBe(true);
  });

  it("CSV の出力は、本変換を実行したセッションだけに許す", async () => {
    const { workflow, store } = setup();
    const id = uploaded(workflow);
    await workflow.propose(id);
    expect(workflow.exportCsv(id).ok).toBe(false);
    workflow.approve(id);
    const notYet = workflow.exportCsv(id);
    expect(!notYet.ok && notYet.error.code).toBe("not_converted");

    const converted = workflow.convert(id);
    const before = store.get(id);
    const exported = workflow.exportCsv(id);
    expect(exported.ok && converted.ok && exported.value.csv).toBe(
      converted.ok && converted.value.csv,
    );
    // GET から呼ぶので、状態を書き換えない
    expect(store.get(id)).toEqual(before);

    // 変換後に案を変えたら、古い承認の結果を配らない
    const edited = workflow.editPlan(id, {
      mappings: validPlan().mappings.map((m) =>
        m.target === "contact_name"
          ? { target: m.target, kind: "unmapped", reason: "" }
          : m,
      ),
    });
    expect(edited.ok && edited.value.status).toBe("draft");
    expect(workflow.exportCsv(id).ok).toBe(false);
    expect(workflow.exportCsv("missing").ok).toBe(false);
  });

  it("形の合わない案の保存を拒否する", async () => {
    const { workflow } = setup();
    const id = uploaded(workflow);
    await workflow.propose(id);
    const result = workflow.editPlan(id, {
      mappings: [{ target: "email", kind: "mapped", code: "x => x" }],
    });
    expect(!result.ok && result.error.code).toBe("invalid_shape");
  });

  it("意味の検証に失敗する案は保存でき、プレビューは問題を返して変換しない", async () => {
    const { workflow } = setup();
    const id = uploaded(workflow);
    await workflow.propose(id);
    expect(workflow.editPlan(id, emptyPlan()).ok).toBe(true);

    const preview = workflow.preview(id);
    expect(preview.ok && preview.value.conversion).toBeNull();
    expect(preview.ok && preview.value.issues.map((i) => i.code)).toEqual([
      "required_unmapped",
    ]);
    expect(workflow.approve(id).ok).toBe(false);
  });

  it("提案が失敗したら proposal_failed になり、やり直すと成功する", async () => {
    let calls = 0;
    const { workflow } = setup(async () =>
      ++calls === 1
        ? { ok: false, error: { code: "api_error", message: "失敗" } }
        : { ok: true, plan: validPlan() },
    );
    const id = uploaded(workflow);

    const failed = await workflow.propose(id);
    expect(failed.ok && failed.value.status).toBe("proposal_failed");
    expect(failed.ok && failed.value.proposalError?.code).toBe("api_error");

    const retried = await workflow.propose(id);
    expect(retried.ok && retried.value.status).toBe("draft");
  });

  it("提案の処理が例外を投げても proposal_failed になる", async () => {
    const { workflow } = setup(async () => {
      throw new Error("boom");
    });
    const id = uploaded(workflow);
    const result = await workflow.propose(id);
    expect(result.ok && result.value.status).toBe("proposal_failed");
  });

  it("提案が失敗したあと、手動で作り始められる", async () => {
    const { workflow } = setup(async () => ({
      ok: false,
      error: { code: "refusal", message: "拒否" },
    }));
    const id = uploaded(workflow);
    await workflow.propose(id);
    const manual = workflow.startManual(id);
    expect(manual.ok && manual.value.plan).toEqual(emptyPlan());
  });

  it("提案の途中に来た 2 回目の依頼は LLM を呼ばずに拒否する", async () => {
    let calls = 0;
    let release: () => void = () => {};
    const { workflow } = setup(async () => {
      calls++;
      await new Promise<void>((resolve) => (release = resolve));
      return { ok: true, plan: validPlan() };
    });
    const id = uploaded(workflow);

    const first = workflow.propose(id);
    const second = await workflow.propose(id);
    expect(!second.ok && second.error.code).toBe("proposal_in_progress");

    release();
    expect((await first).ok).toBe(true);
    expect(calls).toBe(1);
  });

  it("存在しないセッションにはエラーを返す", () => {
    const { workflow } = setup();
    const result = workflow.approve("missing");
    expect(!result.ok && result.error.code).toBe("not_found");
  });
});

describe("session store", () => {
  it("保存済みのデータがスキーマに合わなければ、読めないセッションとして返す", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { workflow, store } = setup();
    const id = uploaded(workflow);
    const session = store.get(id);
    // 古いスキーマで保存された行を模す
    store.save({ ...session, status: "unknown_status" } as never);
    expect(() => store.get(id)).toThrow();
    const result = workflow.get(id);
    expect(!result.ok && result.error.code).toBe("unreadable_session");
    expect(workflow.approve(id).ok).toBe(false);
  });

  it("保存したセッションを同じ内容で読み出す", async () => {
    const { workflow, store } = setup();
    const id = uploaded(workflow);
    const proposed = await workflow.propose(id);
    expect(proposed.ok && store.get(id)).toEqual(proposed.ok && proposed.value);
  });
});
