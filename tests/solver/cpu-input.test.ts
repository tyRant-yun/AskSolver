import { test } from "node:test";
import assert from "node:assert/strict";
import { copyCpuInput } from "../../src/modules/analysis/cpu-input.ts";
import { initialStudyDraft } from "../../src/modules/analysis/study-draft.ts";

test("only the exact solved study can offer a fresh, independent copy of the submitted inputs", () => {
  const studyId = "b".repeat(64);
  const draft = structuredClone(initialStudyDraft);
  const settings = {
    bits: 32,
    threads: 1,
    byteAudit: true,
    adaptive: false,
    preferNative: true,
  };
  const saved = { studyId, draft, settings };
  const copy = copyCpuInput(saved, studyId);
  assert.deepEqual(copy, { studioDraft: draft, cpuSettings: settings });
  copy!.studioDraft.streetMenus.river[0].bet = "25%";
  assert.equal(draft.streetMenus.river[0].bet, "50%");
  assert.equal(copyCpuInput(saved, undefined), undefined);
  assert.equal(copyCpuInput(saved, "a".repeat(64)), undefined);
  for (const invalid of [
    undefined,
    { ...saved, jobId: "stale" },
    { ...saved, plan: { blocked: [] } },
    { ...saved, draft: { ...draft, board: null } },
    { ...saved, settings: { ...settings, bits: 4 } },
    { ...saved, settings: { ...settings, threads: 0 } },
  ])
    assert.equal(copyCpuInput(invalid, studyId), undefined);
});
