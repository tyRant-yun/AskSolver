import assert from "node:assert/strict";
import { test } from "node:test";
import {
  practiceStudyUrl,
  practiceExperimentUrl,
  practiceReviewUrl,
  practiceEntry,
} from "../../src/modules/play/practice-links.ts";
const id = "a".repeat(64),
  handId = "cb803be0-33ab-4cfd-9980-7878a02a1c91";
const read = (url: string) =>
  practiceEntry(new URL(url, "https://local.invalid").searchParams);
test("study and completed-hand links only preselect a single verified identity", () => {
  assert.deepEqual(read(practiceStudyUrl(id)), {
    kind: "study",
    studyId: id,
    hero: "random",
  });
  assert.deepEqual(read(practiceStudyUrl(id, 1)), {
    kind: "study",
    studyId: id,
    hero: 1,
  });
  assert.deepEqual(read(practiceReviewUrl(handId, 2)), {
    kind: "review",
    handId,
    decision: 2,
  });
  assert.equal(read("/play?hand=" + handId + "&decision=2"), null);
  for (const extra of [
    "&hero=-1",
    "&hero=0&hero=1",
    "&practiceStudy=" + id,
    "&hand=" + handId,
    "&decision=2",
    "&seed=abc",
    "&heroCombo=AhAs",
    "&review=1",
  ])
    assert.deepEqual(read(practiceStudyUrl(id) + extra), { kind: "invalid" });
  for (const invalid of ["study-" + id, id.slice(1), "", "A".repeat(64)])
    assert.deepEqual(read("/play?practiceStudy=" + invalid), {
      kind: "invalid",
    });
  assert.deepEqual(read("/play?hand=" + handId + "&decision=300&review=1"), {
    kind: "invalid",
  });
});

test("opponent links require an unambiguous local job and matching receipt", () => {
  const url =
    "/play?practiceStudy=" +
    id +
    "&experimentJob=" +
    handId +
    "&experimentReceipt=" +
    "b".repeat(64);
  assert.equal(url, practiceExperimentUrl(id, handId, "b".repeat(64)));
  assert.deepEqual(read(url), {
    kind: "study",
    studyId: id,
    hero: "random",
    experiment: { jobId: handId, evidenceSha256: "b".repeat(64) },
  });
  for (const malformed of [
    url + "&hero=0",
    url + "&scale=0.5",
    url + "&apply=1",
    url + "&experimentJob=" + handId,
    url + "&seed=abc",
    url.replace("practiceStudy=" + id + "&", ""),
    url.split("&experimentReceipt=")[0],
    url.replace("&experimentJob=" + handId, ""),
    url.replace(handId, "fake"),
    url.slice(0, -1),
  ])
    assert.deepEqual(read(malformed), { kind: "invalid" }, malformed);
});
