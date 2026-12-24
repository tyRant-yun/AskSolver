import assert from "node:assert/strict";
import test from "node:test";
import {
  cfr,
  dcfr,
  historicalDcfr,
  precisionFromReceipt,
} from "../../runtime/engines/resident-adapter.ts";

const layout = {
  version: "resident-dcfr-layout/1",
  turnRiverStorage: "e6m9-weyl/1",
  archiveAverageEncoding: "little-endian-fp32",
  residentTableBytes: 384,
  physicalPolicyBytes: 512,
} as const;
test("precision comes from the receipt, not the export encoding, private-hand sharing or archive size", () => {
  for (const trainingLayout of [
    layout,
    { ...layout, riverHandMapping: "exact-suits-compact-reach/1" },
  ])
    assert.deepEqual(
      precisionFromReceipt(dcfr, { trainingLayout, fp32TableBytes: 1024 }),
      { mode: "turn-river-e6m9", stateBytes: 384 },
    );
  for (const id of [cfr, historicalDcfr])
    assert.deepEqual(precisionFromReceipt(id, { fp32TableBytes: 1024 }), {
      mode: "fp32",
      stateBytes: 1024,
    });
});
test("legacy river half averages are not mislabeled as E6M9; unrecognized identities have no precision claim", () => {
  const legacy = {
    averageStorage: "river-binary16/1",
    residentTableBytes: 768,
  };
  assert.deepEqual(precisionFromReceipt(cfr, legacy), {
    mode: "legacy-river-fp16",
    stateBytes: 768,
  });
  assert.equal(precisionFromReceipt(dcfr, {}), undefined);
  assert.equal(precisionFromReceipt("unknown", {}), undefined);
  assert.equal(
    precisionFromReceipt(cfr, { trainingLayout: layout }),
    undefined,
  );
  assert.equal(
    precisionFromReceipt(dcfr, { trainingLayout: layout, ...legacy }),
    undefined,
  );
  assert.equal(
    precisionFromReceipt(cfr, { averageStorage: "unknown" }),
    undefined,
  );
});
