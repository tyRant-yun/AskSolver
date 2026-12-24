import { test } from "node:test";
import assert from "node:assert/strict";
import { compactJobStates, type CompactJobOwner } from "../../runtime/engines/compact-job-state.ts";

type State = { id?: string; owner?: CompactJobOwner; stage: string; key?: string };
test("late desktop polling cannot observe a different completed research job", () => {
  const states = compactJobStates<State>({ stage: "idle" });
  states.set({ id:"A",owner:"desktop",stage:"running" });
  states.set({ id:"A",owner:"desktop",stage:"saved",key:"A-result" });
  states.set({ id:"B",owner:"research",stage:"running" });
  states.set({ id:"B",owner:"research",stage:"saved",key:"B-result" });
  assert.equal(states.get("A","desktop")?.key,"A-result");
  assert.equal(states.get(undefined,"desktop")?.key,"A-result");
  assert.equal(states.get()?.key,"B-result");
  assert.equal(states.get("B","desktop"),undefined);
  assert.equal(states.get("unknown"),undefined);
  states.set({id:"C",owner:"desktop",stage:"running"});
  assert.equal(states.get(undefined,"desktop")?.id,"C");
  assert.equal(states.get("A","desktop")?.key,"A-result");
});
test("status history is bounded while retaining the latest desktop and latest worker states", () => {
  const states = compactJobStates<State>({stage:"idle"},2);
  states.set({id:"A",owner:"desktop",stage:"saved"});
  states.set({id:"B",owner:"research",stage:"saved"});
  states.set({id:"C",owner:"research",stage:"saved"});
  assert.equal(states.get("A"),undefined);
  assert.equal(states.get(undefined,"desktop")?.id,"A");
  assert.equal(states.get()?.id,"C");
});
