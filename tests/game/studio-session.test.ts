import { test } from "node:test";
import assert from "node:assert/strict";
import {
  blankStudio,
  parseStudio,
  readStudioFile,
  transfer,
} from "../../src/modules/analysis/studio-session.ts";
import {
  parseRange,
  studyBoard,
  effectiveStudyRanges,
} from "../../src/modules/analysis/range-text.ts";
import { studyDraftSchema } from "../../src/modules/analysis/study-draft.ts";

test("line packs validate every seat, keep original anchor weights and never merge branches", () => {
  const hu = blankStudio();
  const six = blankStudio(["SB", "BB"]);
  six.reference = "研究样本";
  six.ranges.open = { AsAh: 4321 };
  six.ranges.three = { KsKh: 10000 };
  six.ranges.defend = { AsAh: 1100 };
  six.anchors.defend = [{ AsAh: 1100 }];
  const pack = (...lines: unknown[]) =>
    JSON.stringify({ format: "riverline-lines/1", lines });
  const parsed = readStudioFile(pack(hu, six));
  assert.deepEqual(parsed, [hu, six]);
  assert.match(transfer(parsed[1], "defend").preflopSource, /研究样本/);
  assert.throws(() => transfer(parsed[1], "call"), /范围为空/);
  assert.throws(() => readStudioFile(pack(hu, hu)));
  assert.throws(() => readStudioFile(pack()));
  assert.throws(() =>
    readStudioFile(
      JSON.stringify({ format: "riverline-hu-line/1", data: six }),
    ),
  );
  six.ranges.four = { AsAh: 3222 };
  assert.throws(() => readStudioFile(pack(hu, six)), /超限/);
});

test("HU line reopens with anchors, decimals, seats and full pre-blocker support", () => {
  const data = blankStudio();
  data.sizes.three = "10.75";
  data.anchors.open = [{ AdAc: 3712.5 }];
  const copy = parseStudio(JSON.stringify(data));
  assert.deepEqual(copy, data);
  const draft = studyDraftSchema.parse(transfer(copy, "defend"));
  assert.equal(draft.pot, "21.5");
  assert.equal(draft.stack, "89.25");
  assert.equal(draft.board, "");
  for (const [text, w] of [
    [draft.ip, copy.ranges.defend],
    [draft.oop, copy.ranges.three],
  ] as const) {
    const parsed = parseRange(text);
    assert.equal(Object.keys(parsed).length, Object.keys(w).length);
    for (const c in w) assert(Math.abs(parsed[c] - w[c]) < 1e-9);
  }
  const input = effectiveStudyRanges(draft.oop, draft.ip, "8h7d2c");
  assert.deepEqual(
    input,
    effectiveStudyRanges(draft.oop, draft.ip, "8h 7d 2c"),
  );
  assert.throws(() => studyBoard("8h8h2c"));
  assert.throws(() => studyBoard("8h7d2"));
});
test("invalid line backups and ambiguous amounts cannot seed a study", () => {
  const original = blankStudio();
  const encoded = JSON.stringify(original);
  assert.throws(() => parseStudio(encoded.slice(1)));
  assert.throws(() => parseStudio('{"__proto__":{},' + encoded.slice(1)));
  assert.throws(() =>
    parseStudio(
      JSON.stringify({ ...original, anchors: { three: [{ XX: 5000 }] } }),
    ),
  );
  assert.throws(() =>
    parseStudio(
      JSON.stringify({ ...original, ranges: { ...original.ranges, open: {} } }),
    ),
  );
  original.sizes.three = "0x10";
  assert.throws(() => transfer(original, "defend"));
  assert.equal(transfer(original, "call").pot, "5");
});

test("all six-max pairs keep physical ranges, dead blinds and seat order through every closing action", () => {
  const seats = ["UTG", "HJ", "CO", "BTN", "SB", "BB"] as const;
  const after = ["SB", "BB", "UTG", "HJ", "CO", "BTN"];
  const paid = { call: 2.5, defend: 10, last: 24 };
  for (const [i, a] of seats.entries())
    for (const b of seats.slice(i + 1)) {
      const data = blankStudio([a, b]);
      data.sizes = { stack: "100", open: "2.5", three: "10", four: "24" };
      data.ranges = {
        open: { AsAh: 8000 },
        defend: { AsAh: 2200 },
        four: { AsAh: 4200 },
        call: { KsKh: 2500 },
        three: { KsKh: 6300 },
        last: { KsKh: 3050 },
      };
      const copy = parseStudio(JSON.stringify(data));
      assert.deepEqual(copy, data);
      for (const end of ["call", "defend", "last"] as const) {
        const d = studyDraftSchema.parse(transfer(copy, end));
        const first = after.indexOf(a) < after.indexOf(b);
        assert.deepEqual(
          parseRange(first ? d.oop : d.ip),
          data.ranges[
            end === "call" ? "open" : end === "defend" ? "defend" : "four"
          ],
        );
        assert.deepEqual(
          parseRange(first ? d.ip : d.oop),
          data.ranges[end === "defend" ? "three" : end],
        );
        const dead = a === "SB" ? 0 : b === "SB" ? 1 : b === "BB" ? 0.5 : 1.5;
        assert.equal(+d.pot, 2 * paid[end] + dead);
        assert.equal(+d.stack, 100 - paid[end]);
        assert.equal(d.preflopSource.match(/弃牌(?= → | · )/g)?.length, 4);
        assert.deepEqual(JSON.parse(d.preflopTableContext).seats, [a, b]);
      }
    }
});
test("legacy HU and six-max blind battles have opposite orders and cannot share an invalid pair", () => {
  const d = blankStudio();
  const old = transfer(d, "call");
  assert.match(old.preflopSource, /SB 开池 2.5 → BB 跟注/);
  const six = transfer({ ...d, pair: ["SB", "BB"] }, "call");
  assert.equal(old.oop, six.ip);
  assert.equal(old.ip, six.oop);
  for (const pair of [
    ["SB", "SB"],
    ["BB", "SB"],
    ["BTN/SB", "BB"],
  ])
    assert.throws(() => parseStudio(JSON.stringify({ ...d, pair })));
});
