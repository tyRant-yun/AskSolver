import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { handClasses } from "../../src/modules/study/domain.ts";
import {
  huSeedSizes,
  seedHuDraft,
} from "../../src/modules/analysis/hu-reference-draft.ts";
import {
  decodeHuSnapshot,
  huRate,
  nodeAt,
  verifiedHuSnapshot,
} from "../../src/modules/analysis/hu-reference.ts";
import {
  compareHuDraft,
  studioHuSelection,
} from "../../src/modules/analysis/hu-reference-compare.ts";
import type {
  HuDepth,
  HuSource,
} from "../../src/modules/analysis/hu-reference-types.ts";
import {
  blankStudio,
  lineKeys,
  readStudioFile,
  studioFileText,
  type StudioData,
} from "../../src/modules/analysis/studio-session.ts";
import { emptyLine } from "../../src/modules/analysis/range-studio-profile.ts";
import {
  draftFromScene,
  sceneFromLine,
  studyLine,
} from "../../src/modules/analysis/studio-handoff.ts";
import { rangeRevision } from "../../src/modules/analysis/studio-automatic.ts";

function read(model: HuSource, depth: HuDepth) {
  const path = new URL(
    "../../src/modules/analysis/hu-data/" + model + "-" + depth + ".json",
    import.meta.url,
  );
  return decodeHuSnapshot(readFileSync(path, "utf8"), model, depth);
}
function fresh(): StudioData {
  return {
    slot: "open",
    anchors: {},
    sizes: { stack: "", open: "", three: "", four: "" },
    ranges: emptyLine(),
  };
}
function near(a: number, b: number, tol = 1e-8) {
  assert(Math.abs(a - b) < tol, String(a) + " vs " + b);
}

test("only verified single-size models can seed clean HU drafts without changing entered amounts", async () => {
  const file = await read("single", 100);
  const game = file.games.find((g) => g.sizes?.open === 2.5)!;
  const pub = await read("published", 100);
  const copy = structuredClone(file);
  assert(verifiedHuSnapshot(file));
  assert(!verifiedHuSnapshot(copy));
  assert(Object.isFrozen(game.nodes[0].actions[1].probability));
  assert.throws(
    () => seedHuDraft(fresh(), copy, copy.games[0]),
    /hu-seed-unavailable/,
  );
  assert.throws(
    () => seedHuDraft(fresh(), file, copy.games[0]),
    /hu-seed-unavailable/,
  );
  assert.throws(
    () => seedHuDraft(fresh(), pub, pub.games[0]),
    /hu-seed-unavailable/,
  );
  for (const invalid of [
    { ...fresh(), pair: ["SB", "BB"] },
    { ...fresh(), pair: ["BTN", "BB"] },
    { ...fresh(), anchors: { call: [{ AsAh: 40 }] } },
    { ...fresh(), ranges: { ...emptyLine(), call: { AsAh: 0 } } },
    { ...fresh(), profiles: {} },
    { ...fresh(), reference: "study" },
    { ...fresh(), automatic: {} },
    blankStudio(),
    ...["50", "99", "100.0001", " 100 ", "1e2"].map((stack) => ({
      ...fresh(),
      sizes: { ...fresh().sizes, stack },
    })),
    ...(["open", "three", "four"] as const).map((key) => ({
      ...fresh(),
      sizes: { ...fresh().sizes, [key]: "2.55" },
    })),
  ] satisfies StudioData[]) {
    const prior = structuredClone(invalid);
    assert.equal(huSeedSizes(invalid, file, game), undefined);
    assert.throws(
      () => seedHuDraft(invalid, file, game),
      /hu-seed-unavailable/,
    );
    assert.deepEqual(invalid, prior);
  }
  const line = fresh();
  line.sizes.stack = "100.00";
  line.sizes.open = "2.50";
  const prior = structuredClone(line);
  const result = seedHuDraft(line, file, game);
  assert.deepEqual(line, prior);
  assert.deepEqual(result.sizes, {
    stack: "100.00",
    open: "2.50",
    three: "10",
    four: "24",
  });
  assert.deepEqual({ ...result, ...rangeRevision(line) }.ranges, line.ranges);
  assert.equal({ ...result, ...rangeRevision(line) }.reference, undefined);
});

for (const depth of [100, 50, 20] as const) {
  test(
    "HU " +
      depth +
      " bb · project six actions with blockers and recover all three study paths",
    async () => {
      const file = await read("single", depth);
      for (const game of file.games) {
        const line = seedHuDraft(fresh(), file, game);
        const { open, three, four } = game.sizes!;
        assert.match(
          line.reference!,
          /HU RM\+ v1 .*no limp .*checkdown .*study only/,
        );
        assert.deepEqual(
          readStudioFile(studioFileText(line))[0].ranges,
          line.ranges,
        );
        for (const slot of lineKeys) {
          const { path, move } = studioHuSelection({ ...line, slot });
          const node = nodeAt(game, path)!;
          const action = node.actions.find((a) => a.move === move)!;
          const report = compareHuDraft(line, file, game, node, move);
          assert.equal(report.status, "ok");
          const stats = huRate(node, action);
          near(report.frequency, stats.joint);
          near(report.own, stats.own);
          near(report.coverage, stats.coverage);
          if (depth === 100 && open === 2.5 && slot === "last") {
            near(report.frequency, 0.706593, 1e-5);
            near(report.own, 0.69191, 1e-5);
            near(report.coverage, 0.15109, 1e-5);
          }
          near(report.reach, node.reach);
          for (const [i, h] of handClasses.entries()) {
            for (const c of h.combos) {
              const expected = node.own[i] * action.probability[i];
              near((line.ranges[slot][c] ?? 0) / 10000, expected, 1e-9);
            }
            if (report.byHand[i] !== null)
              near(report.byHand[i]!, action.probability[i], 1e-9);
          }
        }
        for (const [slot, paid] of [
          ["call", open],
          ["defend", three],
          ["last", four],
        ] as const) {
          const step = sceneFromLine({ ...line, slot });
          assert.equal(step.snapshot.table, "hu");
          assert.deepEqual(step.snapshot.seats, { oop: "BB", ip: "BTN/SB" });
          assert.equal(step.snapshot.potCbb, paid * 200);
          assert.equal(step.snapshot.stackCbb, (depth - paid) * 100);
          assert.deepEqual(
            step.snapshot.ip,
            slot === "call"
              ? line.ranges.open
              : slot === "last"
                ? line.ranges.four
                : line.ranges.defend,
          );
          assert.deepEqual(
            step.snapshot.oop,
            slot === "defend" ? line.ranges.three : line.ranges[slot],
          );
          assert.equal(step.snapshot.source.kind, "imported");
          assert(step.snapshot.source.label.includes("checkdown"));
          const draft = await draftFromScene(step);
          const restored = (await studyLine(draft)).data;
          assert.equal(restored.reference, line.reference);
          assert.deepEqual(restored.ranges, line.ranges);
        }
      }
    },
  );
}
