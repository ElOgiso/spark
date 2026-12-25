import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { handlePlanChatMessage, parsePlanCreate, PLAN_STORAGE_KEY } from "./planChat";

function memStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    map,
  };
}
const SCOPE = "user1:brand1";

describe("planChat", () => {
  it("parses title, steps and credit estimates", () => {
    const parsed = parsePlanCreate(
      "make a plan for Launch video: research hooks; write script; generate scenes (40 credits)",
    );
    assert.equal(parsed?.title, "Launch video");
    assert.deepEqual(parsed?.steps, [
      { label: "research hooks", estCredits: 0 },
      { label: "write script", estCredits: 0 },
      { label: "generate scenes", estCredits: 40 },
    ]);
  });

  it("non-plan, production and conversational messages fall through", () => {
    const st = memStorage();
    assert.equal(handlePlanChatMessage("make a video about Lagos", SCOPE, st), null);
    assert.equal(handlePlanChatMessage("what is the plan for growth?", SCOPE, st), null);
    assert.equal(handlePlanChatMessage("generate scenes (40 credits)", SCOPE, st), null);
    // No explicit separator form: the model should handle these, not a
    // one-step plan titled after the rest of the sentence.
    assert.equal(handlePlanChatMessage("make a plan for tomorrow", SCOPE, st), null);
    assert.equal(handlePlanChatMessage("create a plan to grow my channel", SCOPE, st), null);
  });

  it("create, show, sequential start, complete, receipt", () => {
    const st = memStorage();
    let r = handlePlanChatMessage("make a plan for Launch: research; script", SCOPE, st);
    assert.match(r?.text ?? "", /Nothing has run yet/);
    r = handlePlanChatMessage("start step 2", SCOPE, st);
    assert.match(r?.text ?? "", /not next/);
    r = handlePlanChatMessage("start next step", SCOPE, st);
    assert.match(r?.text ?? "", /marked running/);
    assert.match(r?.text ?? "", /not claimed any result/);
    r = handlePlanChatMessage("complete step: hooks found", SCOPE, st);
    assert.match(r?.text ?? "", /1\/2 done/);
    handlePlanChatMessage("start next step", SCOPE, st);
    r = handlePlanChatMessage("complete step: script v1 (spent 5 credits)", SCOPE, st);
    assert.match(r?.text ?? "", /completes "Launch"/);
    assert.match(r?.text ?? "", /Total spent: 5 credits/);
    // Spoken summary stays short even when the text carries the receipt.
    assert.doesNotMatch(r?.spoken ?? "", /Total spent/);
    assert.match(r?.spoken ?? "", /2 of 2 steps done/);
    r = handlePlanChatMessage("plan receipt", SCOPE, st);
    assert.match(r?.text ?? "", /script — done, spent 5 credits/);
  });

  it("paid step needs approval; reject holds with nothing spent", () => {
    const st = memStorage();
    handlePlanChatMessage("make a plan for Film: generate scenes (40 credits)", SCOPE, st);
    let r = handlePlanChatMessage("start next step", SCOPE, st);
    assert.match(r?.text ?? "", /needs your approval/);
    assert.match(r?.text ?? "", /Nothing is spent yet/);
    r = handlePlanChatMessage("reject step", SCOPE, st);
    assert.match(r?.text ?? "", /back to pending/);
    handlePlanChatMessage("start next step", SCOPE, st);
    r = handlePlanChatMessage("approve step", SCOPE, st);
    assert.match(r?.text ?? "", /Approved/);
    assert.match(r?.text ?? "", /nothing is recorded as spent/);
  });

  it("pause, resume, fail, retry, cancel step", () => {
    const st = memStorage();
    handlePlanChatMessage("plan this: draft; publish", SCOPE, st);
    handlePlanChatMessage("start next step", SCOPE, st);
    assert.match(handlePlanChatMessage("pause step", SCOPE, st)?.text ?? "", /Paused/);
    assert.match(handlePlanChatMessage("resume step", SCOPE, st)?.text ?? "", /Resumed/);
    assert.match(
      handlePlanChatMessage("fail step: source missing", SCOPE, st)?.text ?? "",
      /marked failed/,
    );
    assert.match(handlePlanChatMessage("retry step", SCOPE, st)?.text ?? "", /reset to pending/);
    assert.match(
      handlePlanChatMessage("cancel step 2", SCOPE, st)?.text ?? "",
      /Cancelled step "publish"/,
    );
  });

  it("unfinished plan blocks replacement until cancelled; scopes isolated", () => {
    const st = memStorage();
    handlePlanChatMessage("make a plan for A: one", SCOPE, st);
    const r = handlePlanChatMessage("make a plan for B: two", SCOPE, st);
    assert.match(r?.text ?? "", /already have an unfinished plan/);
    assert.match(handlePlanChatMessage("show my plan", "other:brand", st)?.text ?? "", /No plan saved/);
    assert.match(handlePlanChatMessage("cancel plan", SCOPE, st)?.text ?? "", /cleared/);
    assert.match(handlePlanChatMessage("make a plan for B: two", SCOPE, st)?.text ?? "", /Plan saved/);
  });

  it("step left running across sessions surfaces as paused", () => {
    const st = memStorage();
    const plan = {
      id: "plan-1",
      scope: SCOPE,
      title: "Old",
      costGateCredits: 0,
      createdAt: 1,
      updatedAt: 1,
      steps: [
        {
          id: "step-1",
          label: "render",
          state: "running",
          estCredits: 0,
          spentCredits: null,
          attempts: 1,
          result: null,
          error: null,
        },
      ],
    };
    st.setItem(PLAN_STORAGE_KEY, JSON.stringify({ [SCOPE]: plan }));
    const r = handlePlanChatMessage("show my plan", SCOPE, st);
    assert.match(r?.text ?? "", /\[paused\]/);
    // Same session: resume then show stays running.
    handlePlanChatMessage("resume step", SCOPE, st);
    assert.match(handlePlanChatMessage("show my plan", SCOPE, st)?.text ?? "", /\[running\]/);
  });

  it("polite dressing parses like the bare commands, values stay clean", () => {
    const st = memStorage();
    // Trailing "please" must not land in the last step label.
    assert.deepEqual(
      parsePlanCreate("can you make a plan for Launch: script; render please")?.steps,
      [
        { label: "script", estCredits: 0 },
        { label: "render", estCredits: 0 },
      ],
    );
    handlePlanChatMessage("make a plan for Launch: script; render (20 credits)", SCOPE, st);
    assert.match(handlePlanChatMessage("show my plan please", SCOPE, st)?.text ?? "", /Launch/);
    assert.match(handlePlanChatMessage("can you show my plan?", SCOPE, st)?.text ?? "", /Launch/);
    assert.match(handlePlanChatMessage("plan status please", SCOPE, st)?.text ?? "", /Launch/);
    assert.match(handlePlanChatMessage("show plan receipt please", SCOPE, st)?.text ?? "", /Launch/);
    assert.match(
      handlePlanChatMessage("please start next step", SCOPE, st)?.text ?? "",
      /marked running/,
    );
    assert.match(
      handlePlanChatMessage("complete step: script done please", SCOPE, st)?.text ?? "",
      /done/,
    );
    // Paid step still gates behind approval when asked politely.
    assert.match(
      handlePlanChatMessage("can you start the next step?", SCOPE, st)?.text ?? "",
      /needs your approval/,
    );
    assert.match(handlePlanChatMessage("approve step please", SCOPE, st)?.text ?? "", /Approved/);
    assert.match(handlePlanChatMessage("pause step please", SCOPE, st)?.text ?? "", /Paused/);
    assert.match(
      handlePlanChatMessage("cancel my plan please", SCOPE, st)?.text ?? "",
      /cleared/,
    );
    // Dressing alone never creates a plan from conversation.
    assert.equal(handlePlanChatMessage("can you make a plan for tomorrow", SCOPE, st), null);
    assert.equal(handlePlanChatMessage("please make a plan to grow my channel", SCOPE, st), null);
  });

  it("corrupt storage is treated as no plan, never throws", () => {
    const st = memStorage();
    st.setItem(PLAN_STORAGE_KEY, "{broken");
    assert.match(handlePlanChatMessage("show my plan", SCOPE, st)?.text ?? "", /No plan saved/);
  });
});
