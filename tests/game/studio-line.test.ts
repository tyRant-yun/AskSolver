import { generateRange } from "../../src/modules/analysis/range-builder-model.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  capacity,
  editSlot,
  handoff,
  initialRanges,
  interpolate,
  validateRanges,
  type Ranges,
} from "../../src/modules/analysis/studio-line.ts";

const size = { stack: 100, open: 2.5, three: 8, four: 19 };
const mixed: Ranges = {
  open: { AsAh: 7000, AdAc: 6000 },
  call: { KsKh: 4500, KdKc: 10000 },
  three: { KsKh: 5500 },
  defend: { AsAh: 3000, AdAc: 2000 },
  four: { AsAh: 1000, AdAc: 500 },
  last: { KsKh: 2000.25 },
};

test("example can be restored and handed off at every finish", () => {
  const r = initialRanges();
  assert.deepEqual(validateRanges(JSON.parse(JSON.stringify(r))), r);
  assert.ok(r.three.AsAh > 0 && r.call.AsAh > 0);
  for (const end of ["call", "defend", "last"] as const)
    assert.doesNotThrow(() => handoff(r, end, size));
});

test("only the acting seat's own reach is spent, with sibling shares reserved by default", () => {
  const before = structuredClone(mixed);
  assert.equal(capacity(mixed, "call").KsKh, 4500);
  assert.equal(capacity(mixed, "call", true).KsKh, 10000);
  assert.deepEqual(capacity(mixed, "last"), mixed.three);
  assert.deepEqual(capacity(mixed, "four"), { AsAh: 4000, AdAc: 4000 });
  const request = { AsAh: 9000, AdAc: 123.125, QsQh: 2000 };
  const r = editSlot(mixed, "four", request);
  assert.deepEqual(r.four, { AsAh: 4000, AdAc: 123.125 });
  assert.deepEqual(r.defend, mixed.defend);
  const moved = editSlot(mixed, "four", request, true);
  assert.deepEqual(moved.four, { AsAh: 7000, AdAc: 123.125 });
  assert.deepEqual(moved.defend, { AdAc: 2000 });
  assert.deepEqual(mixed, before);
});

test("shrinking an upstream budget only scales overcommitted downstream hands", () => {
  const r = editSlot(mixed, "open", { AsAh: 2000, AdAc: 3000 });
  assert.deepEqual(r.defend, { AsAh: 1500, AdAc: 2000 });
  assert.deepEqual(r.four, { AsAh: 500, AdAc: 500 });
  const more = editSlot(r, "open", mixed.open);
  assert.deepEqual(more.defend, r.defend);
  assert.deepEqual(more.four, r.four);
  assert.deepEqual(editSlot(mixed, "open", {}).four, {});
  const moved = editSlot(mixed, "call", { KsKh: 9000 }, true);
  assert.deepEqual(moved.three, { KsKh: 1000 });
  assert.deepEqual(moved.last, { KsKh: 1000 });
  assert.deepEqual(editSlot(mixed, "three", { KsKh: 3000 }).last, mixed.last);
  assert.deepEqual(editSlot(mixed, "three", {}).last, {});
});

test("interpolation uses actual mass, preserves suits and resolves ties in input order", () => {
  const low = { AsAh: 5000, AdAc: 5000 };
  const high = { AsAh: 10000, KsKh: 10000, KdKc: 10000 };
  const anchors = [high, low, { QsQh: 10000 }];
  const result = interpolate(anchors, (2 / 1326) * 100);
  const expected = { AsAh: 7500, AdAc: 2500, KsKh: 5000, KdKc: 5000 };
  for (const [combo, value] of Object.entries(expected))
    assert.ok(Math.abs(result[combo] - value) < 1e-9);
  assert.equal(result.QsQh, undefined);
  assert.deepEqual(interpolate(anchors, 0), low);
  assert.deepEqual(interpolate(anchors, 100), high);
  assert.deepEqual(interpolate([low, { QsQh: 10000 }], 10), low);
  const linear = generateRange("linear", 5, {});
  const polar = generateRange("polar", 5, {});
  assert.deepEqual(interpolate([linear, polar], 5), linear);
  assert.throws(() => interpolate([], 50));
  assert.throws(() => interpolate(anchors, NaN));
});

test("handoff uses absolute reaches once and counts posted blinds in both raise-to amounts", () => {
  assert.deepEqual(handoff(mixed, "call", { ...size, three: 0 }), {
    oop: mixed.call,
    ip: mixed.open,
    pot: 5,
    stack: 97.5,
  });
  assert.deepEqual(handoff(mixed, "defend", { ...size, four: NaN }), {
    oop: mixed.three,
    ip: mixed.defend,
    pot: 16,
    stack: 92,
  });
  assert.deepEqual(handoff(mixed, "last", size), {
    oop: mixed.last,
    ip: mixed.four,
    pot: 38,
    stack: 81,
  });
});

test("minimum raise increments and one centibb left are legal, short raises and all-ins are rejected", () => {
  const exact = { stack: 4.04, open: 2.01, three: 3.02, four: 4.03 };
  assert.deepEqual(handoff(mixed, "last", exact), {
    oop: mixed.last,
    ip: mixed.four,
    pot: 8.06,
    stack: 0.01,
  });
  for (const patch of [
    { open: 1.99 },
    { three: 3.01 },
    { four: 4.02 },
    { stack: 4.03 },
    { stack: 4 },
    { open: 2.001 },
    { open: NaN },
  ])
    assert.throws(() => handoff(mixed, "last", { ...exact, ...patch }));
});

test("a shared card blocks a pair and a zero-reach alternative does not rescue it", () => {
  const blocked = {
    ...mixed,
    last: { AsKs: 500, KsKh: 0 },
    three: { AsKs: 500 },
    four: { AsAh: 1000 },
  };
  assert.throws(() => handoff(blocked, "last", size), /相容/);
  assert.throws(() => handoff({ ...mixed, defend: {} }, "defend", size), /BTN/);
  assert.doesNotThrow(() =>
    handoff({ ...blocked, four: mixed.four }, "last", size),
  );
});

test("restore rejects invalid physical hands, broken weights and excess reach instead of repairing them", () => {
  for (const patch of [
    { extra: {} },
    { call: { ["__proto__"]: 1000 } },
    { call: undefined },
    { call: [] },
    { call: null },
    { call: { AhAs: 200 } },
    { call: { AA: 100 } },
    { call: { AsAs: 100 } },
    { call: { KsKh: "100" } },
    { call: { AsAh: NaN } },
    { call: { AsAh: -1 } },
    { call: { AsAh: 10001 } },
    { call: { KsKh: 4500.01 } },
    { four: { AsAh: 4000.01 } },
    { last: { KsKh: 5500.01 } },
  ])
    assert.throws(() => validateRanges({ ...mixed, ...patch }));
});
