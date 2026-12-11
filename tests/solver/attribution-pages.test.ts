import assert from "node:assert/strict";
import { test } from "node:test";
import {
  pageAttribution,
  readAttributionPages,
} from "../../src/modules/analysis/attribution-pages.ts";
import type { HuAttribution } from "../../src/modules/analysis/HuAttributionView.tsx";
const ev: HuAttribution = {
  solution: { id: "s", contentHash: "a".repeat(64) },
  player: 0,
  visitedNodes: 5,
  limit: 512,
  unit: "bb",
  runout: {
    card: "2c",
    cards: ["2c", "Th"],
    eventByCombo: { AcAd: 0.01, AhAs: 0 },
  },
  rows: [
    {
      combo: "AdAc",
      coverage: "available",
      probabilities: [0, 0, 0, 1, 0, 0],
      contributions: [0, 0, 0, 18, 0, 0],
      totalEv: 18,
      nodeEv: 18,
    },
    {
      combo: "AsAh",
      coverage: "zero-reach",
      probabilities: null,
      contributions: null,
    },
  ],
};
test("EV pages retain exact row and river weights, without copying the full map", async () => {
  const first = pageAttribution(ev, 0, 1, "fixed");
  assert.equal(first.page!.next, 1);
  assert.deepEqual(first.runout!.eventByCombo, { AcAd: 0.01 });
  assert.deepEqual(
    await readAttributionPages(async (offset) =>
      pageAttribution(ev, offset, 1, "fixed"),
    ),
    ev,
  );
});
test("EV pages reject partial replies, mismatched queries and duplicated hands", async () => {
  const page = (offset: number) => pageAttribution(ev, offset, 1, "fixed");
  await assert.rejects(
    readAttributionPages(async (offset) =>
      offset ? { ...page(offset), rows: [] } : page(offset),
    ),
    /尚未完整/,
  );
  await assert.rejects(
    readAttributionPages(async (offset) =>
      pageAttribution(ev, offset, 1, offset ? "other" : "fixed"),
    ),
    /不一致/,
  );
  await assert.rejects(
    readAttributionPages(async (offset) =>
      offset ? { ...page(0), page: page(1).page } : page(0),
    ),
    /重复手牌/,
  );
  assert.throws(
    () =>
      pageAttribution(
        { ...ev, runout: { ...ev.runout!, eventByCombo: {} } },
        0,
        1,
        "fixed",
      ),
    /权重/,
  );
});

test("compressed replay pages preserve cached EV separately and reject mismatches", async () => {
  const row = ev.rows[0];
  assert.equal(row.coverage, "available");
  const data = {
    ...ev,
    referenceEv: "frozen-strategy-replay" as const,
    rows: [{ ...row, cachedNodeEv: 18.00015 }, ev.rows[1]],
  };
  const load = async (offset: number) =>
    pageAttribution(data, offset, 1, "fixed");
  assert.deepEqual(await readAttributionPages(load), data);
  await assert.rejects(
    readAttributionPages(async (offset) =>
      offset
        ? { ...(await load(offset)), referenceEv: undefined }
        : load(offset),
    ),
    /不一致/,
  );
  await assert.rejects(
    readAttributionPages(async (offset) =>
      pageAttribution({ ...data, rows: ev.rows }, offset, 1, "fixed"),
    ),
    /量化缓存/,
  );
});
