import { describe, expect, it } from "vitest";
import { SAMPLE_HEADERS, validPlan } from "./fixtures";
import type { MappingPlan } from "./mapping";
import { hashPlan } from "./plan-hash";
import {
  SESSION_STATUSES,
  createSession,
  emptyPlan,
  transition,
  type Session,
  type SessionEvent,
} from "./session";

const T0 = "2026-01-01T00:00:00.000Z";
const T1 = "2026-01-01T00:01:00.000Z";
const T3 = "2026-01-01T00:03:00.000Z";

function newSession(): Session {
  return createSession({
    id: "s1",
    fileName: "customers.csv",
    csv: { headers: [...SAMPLE_HEADERS], rows: [["A", "", "", "", "", "", ""]] },
    now: T0,
  });
}

/** 操作を順に適用する。途中で失敗したらテストを落とす。 */
function run(session: Session, ...events: SessionEvent[]): Session {
  return events.reduce((current, event) => {
    const result = transition(current, event, T1);
    if (!result.ok) throw new Error(`${event.type}: ${result.error.message}`);
    return result.session;
  }, session);
}

function errorCode(session: Session, event: SessionEvent, now = T1) {
  const result = transition(session, event, now);
  return result.ok ? null : result.error.code;
}

const proposed = (plan: MappingPlan = validPlan()): SessionEvent[] => [
  { type: "propose_started" },
  { type: "proposal_succeeded", plan },
];

function editedPlan(): MappingPlan {
  const plan = validPlan();
  plan.mappings[0] = {
    target: "company_name",
    kind: "mapped",
    source: { op: "copy", column: "会社名" },
    steps: [],
    reason: "",
  };
  return plan;
}

describe("transition: 通常の流れ", () => {
  it("アップロードから本変換まで進む", () => {
    const session = run(
      newSession(),
      ...proposed(),
      { type: "approved" },
      { type: "converted" },
    );
    expect(session.status).toBe("converted");
    expect(session.approval).toEqual({
      planHash: hashPlan(validPlan()),
      approvedAt: T1,
    });
    expect(session.convertedAt).toBe(T1);
  });

  it("元のセッションを書き換えない", () => {
    const session = newSession();
    const snapshot = structuredClone(session);
    transition(session, { type: "propose_started" }, T1);
    expect(session).toEqual(snapshot);
  });

  it("converted のあとも本変換をもう一度実行できる", () => {
    const session = run(
      newSession(),
      ...proposed(),
      { type: "approved" },
      { type: "converted" },
      { type: "converted" },
    );
    expect(session.status).toBe("converted");
  });
});

describe("transition: 承認", () => {
  it("未承認の案では本変換を実行できない", () => {
    const draft = run(newSession(), ...proposed());
    expect(errorCode(draft, { type: "converted" })).toBe("invalid_transition");
  });

  it("承認後に案を変更すると draft に戻り、承認が消える", () => {
    const session = run(
      newSession(),
      ...proposed(),
      { type: "approved" },
      { type: "plan_edited", plan: editedPlan() },
    );
    expect(session.status).toBe("draft");
    expect(session.approval).toBeNull();
    expect(errorCode(session, { type: "converted" })).toBe("invalid_transition");
  });

  it("本変換のあとに案を変更しても draft に戻り、再承認が必要になる", () => {
    const session = run(
      newSession(),
      ...proposed(),
      { type: "approved" },
      { type: "converted" },
      { type: "plan_edited", plan: editedPlan() },
    );
    expect(session.status).toBe("draft");
    expect(session.convertedAt).toBeNull();
  });

  it("状態が approved でも、案が承認時と違えば本変換を拒否する", () => {
    const approved = run(newSession(), ...proposed(), { type: "approved" });
    // 状態遷移を通さずに案だけが書き換わった場合（保存データの不整合）を想定する
    const tampered: Session = { ...approved, plan: editedPlan() };
    expect(errorCode(tampered, { type: "converted" })).toBe("approval_mismatch");
  });

  it("意味の検証に失敗する案は承認できず、問題を返す", () => {
    const draft = run(newSession(), ...proposed(emptyPlan()));
    const result = transition(draft, { type: "approved" }, T1);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("invalid_plan");
      expect(result.error.issues.map((i) => i.code)).toEqual(["required_unmapped"]);
    }
  });

  it("意味の検証に失敗する案でも draft には保存できる", () => {
    const draft = run(newSession(), ...proposed(), {
      type: "plan_edited",
      plan: emptyPlan(),
    });
    expect(draft.status).toBe("draft");
  });
});

describe("transition: 提案の失敗と再試行", () => {
  const failed = () =>
    run(
      newSession(),
      { type: "propose_started" },
      { type: "proposal_failed", error: { code: "api_error", message: "失敗" } },
    );

  it("失敗したら proposal_failed になり、エラーを持つ", () => {
    const session = failed();
    expect(session.status).toBe("proposal_failed");
    expect(session.proposalError).toEqual({ code: "api_error", message: "失敗" });
  });

  it("失敗のあと提案をやり直せて、前のエラーは消える", () => {
    const session = run(failed(), { type: "propose_started" });
    expect(session.status).toBe("proposing");
    expect(session.proposalError).toBeNull();
  });

  it("失敗のあと手動で作り始めると、全項目が未対応の案になる", () => {
    const session = run(failed(), { type: "manual_started" });
    expect(session.status).toBe("draft");
    expect(session.plan).toEqual(emptyPlan());
  });

  it("draft から提案をやり直して失敗しても、直していた案は残る", () => {
    const session = run(
      newSession(),
      ...proposed(),
      { type: "plan_edited", plan: editedPlan() },
      { type: "propose_started" },
      { type: "proposal_failed", error: { code: "api_error", message: "失敗" } },
      { type: "manual_started" },
    );
    expect(session.plan).toEqual(editedPlan());
  });

  it("提案の途中では 2 回目の提案を拒否する", () => {
    const proposing = run(newSession(), { type: "propose_started" });
    expect(errorCode(proposing, { type: "propose_started" }, T1)).toBe(
      "proposal_in_progress",
    );
  });

  it("開始から 2 分を過ぎた proposing は再試行できる", () => {
    const proposing = run(newSession(), { type: "propose_started" });
    const result = transition(proposing, { type: "propose_started" }, T3);
    expect(result.ok && result.session.proposalStartedAt).toBe(T3);
  });
});

describe("transition: 表にない組み合わせ", () => {
  const reach: Record<(typeof SESSION_STATUSES)[number], () => Session> = {
    uploaded: newSession,
    proposing: () => run(newSession(), { type: "propose_started" }),
    proposal_failed: () =>
      run(
        newSession(),
        { type: "propose_started" },
        { type: "proposal_failed", error: { code: "x", message: "x" } },
      ),
    draft: () => run(newSession(), ...proposed()),
    approved: () => run(newSession(), ...proposed(), { type: "approved" }),
    converted: () =>
      run(newSession(), ...proposed(), { type: "approved" }, { type: "converted" }),
  };

  const events: SessionEvent[] = [
    { type: "propose_started" },
    { type: "proposal_succeeded", plan: validPlan() },
    { type: "proposal_failed", error: { code: "x", message: "x" } },
    { type: "manual_started" },
    { type: "plan_edited", plan: validPlan() },
    { type: "approved" },
    { type: "converted" },
  ];

  const allowed = new Set([
    "uploaded:propose_started",
    "proposing:proposal_succeeded",
    "proposing:proposal_failed",
    "proposal_failed:propose_started",
    "proposal_failed:manual_started",
    "draft:plan_edited",
    "draft:propose_started",
    "draft:approved",
    "approved:plan_edited",
    "approved:converted",
    "converted:converted",
    "converted:plan_edited",
  ]);

  it.each(
    SESSION_STATUSES.flatMap((status) =>
      events.map((event) => [status, event.type, event] as const),
    ),
  )("%s で %s", (status, type, event) => {
    const result = transition(reach[status](), event, T1);
    expect(result.ok).toBe(allowed.has(`${status}:${type}`));
    if (!result.ok) expect(result.error.message).not.toBe("");
  });
});

describe("hashPlan", () => {
  it("同じ内容なら同じハッシュになる", () => {
    expect(hashPlan(validPlan())).toBe(hashPlan(validPlan()));
  });

  it("キーの順序が違っても同じハッシュになる", () => {
    const reordered = {
      mappings: validPlan().mappings.map((m) =>
        Object.fromEntries(Object.entries(m).reverse()),
      ),
    } as MappingPlan;
    expect(hashPlan(reordered)).toBe(hashPlan(validPlan()));
  });

  it("reason だけを変えてもハッシュは変わらない", () => {
    const plan = validPlan();
    plan.mappings[0] = { ...plan.mappings[0]!, reason: "書き換えた理由" };
    expect(hashPlan(plan)).toBe(hashPlan(validPlan()));
  });

  it("変換に影響する変更でハッシュが変わる", () => {
    expect(hashPlan(editedPlan())).not.toBe(hashPlan(validPlan()));
  });
});
