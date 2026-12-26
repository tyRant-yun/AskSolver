import test from "node:test";
import assert from "node:assert/strict";
import {
  blankStudio,
  lastPairKey,
  pairKey,
  readStudioDraft,
  readStudioFile,
  saveStudioDraft,
  studioFileText,
} from "../../src/modules/analysis/studio-session.ts";
import { updateProfilePreferences } from "../../src/modules/analysis/studio-profile-settings.ts";

const scene = blankStudio(["BTN", "BB"]);
scene.ranges.open = { AdAc: 3712.5 };
scene.anchors.open = [{ AdAc: 1240.5 }];
const prefs = updateProfilePreferences(undefined, { ...scene, slot: "call" }, "reaction:polar", {
  premiumSlowplay: 23,
  individualSlowplay: { AA: 32 },
});
const withSettings = { ...scene, profiles: prefs };

test("a failed range write preserves one complete line and a retry replaces it without stale settings", () => {
  const key = pairKey(scene.pair);
  const map = new Map<string, string>();
  let fail = "";
  const storage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (k === fail) throw Error("quota");
      map.set(k, v);
    },
    removeItem: (k: string) => map.delete(k),
  };
  assert.equal(saveStudioDraft(storage, withSettings), true);
  assert.deepEqual(JSON.parse(map.get(key)!), withSettings);
  const next = blankStudio(scene.pair);
  fail = key;
  assert.throws(() => saveStudioDraft(storage, next), /quota/);
  assert.deepEqual(readStudioDraft(storage, scene.pair), withSettings);
  assert.equal(readStudioDraft(storage), undefined);
  fail = lastPairKey;
  assert.equal(saveStudioDraft(storage, next), false);
  assert.deepEqual(readStudioDraft(storage, scene.pair), next);
  fail = "";
  assert.equal(saveStudioDraft(storage, next), true);
  assert.deepEqual(readStudioDraft(storage, scene.pair), next);
  map.set(key, JSON.stringify(blankStudio()));
  assert.throws(() => readStudioDraft(storage, scene.pair));
});

test("each line carries its own settings through export, reorder and validation", () => {
  const file = studioFileText(withSettings);
  assert.deepEqual(JSON.parse(file).data, withSettings);
  assert.deepEqual(readStudioFile(file), [withSettings]);
  const hu = blankStudio();
  const pack = JSON.parse(studioFileText([withSettings, hu]));
  pack.lines.reverse();
  assert.deepEqual(readStudioFile(JSON.stringify(pack)), [hu, withSettings]);
  assert.throws(() => readStudioFile(studioFileText([scene, withSettings])));
  pack.lines[1].profiles = { bad: { premiumSlowplay: 101 } };
  assert.throws(() => readStudioFile(JSON.stringify(pack)));
  assert.throws(() => readStudioFile(JSON.stringify({ ...JSON.parse(file), lineProfiles: {} })));
});
