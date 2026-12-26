import test from "node:test";
import assert from "node:assert/strict";
import {
  blankStudio,
  pairKey,
  parseStudio,
  readStudioDraft,
  readStudioFile,
  saveStudioDraft,
  studioFileText,
  studioProfilesKey,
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

test("v1 editors can resave ranges without knowing about scenario settings", () => {
  const map = new Map<string, string>();
  const key = pairKey(scene.pair);
  const side = studioProfilesKey(scene.pair);
  let fail = "";
  const storage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (k === fail) throw Error("quota");
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
  // Early v0.3.9 candidate. A failed split must leave its only copy intact.
  const inline = JSON.stringify(withSettings);
  map.set(key, inline);
  for (fail of [side, key]) {
    assert.throws(() => saveStudioDraft(storage, withSettings), /quota/);
    assert.deepEqual([...map], [[key, inline]]);
  }
  fail = "";
  saveStudioDraft(storage, readStudioDraft(storage, scene.pair)!);
  assert.deepEqual(JSON.parse(map.get(key)!), scene);
  const edited = parseStudio(map.get(key)!);
  edited.ranges.open.AdAc = 2345.625;
  map.set(key, JSON.stringify(edited));
  assert.deepEqual(readStudioDraft(storage, scene.pair), { ...edited, profiles: prefs });
  assert.equal(readStudioDraft(storage), undefined);
  saveStudioDraft(storage, { ...edited, profiles: {} });
  assert.deepEqual(readStudioDraft(storage, scene.pair)?.profiles, {});
});

test("v1 backup envelopes carry settings without changing any line or relying on pack order", () => {
  const file = studioFileText(withSettings);
  assert.deepEqual(JSON.parse(file).data, scene);
  assert.deepEqual(readStudioFile(file), [withSettings]);
  const hu = blankStudio();
  const pack = JSON.parse(studioFileText([withSettings, hu]));
  assert.deepEqual(pack.lines, [scene, hu]);
  pack.lines.reverse();
  assert.deepEqual(readStudioFile(JSON.stringify(pack)), [hu, withSettings]);
  pack.lines[1].sizes.stack = "50";
  assert.throws(() => readStudioFile(JSON.stringify(pack)));
  const conflict = JSON.parse(file);
  conflict.data.profiles = {};
  assert.throws(() => readStudioFile(JSON.stringify(conflict)));
});
