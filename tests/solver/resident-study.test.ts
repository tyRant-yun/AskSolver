import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readdirSync,
  unlinkSync,
  rmdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  actionLabel,
  nodeActionSizeContext,
} from "../../src/modules/analysis/action-label.ts";
import {
  readResidentStudy,
  residentRiverEquity,
  residentStudyCandidates,
} from "../../runtime/engines/resident-study.ts";

test("resident library detects only immediate study bundles and does not treat partial markers as valid", () => {
  const dir = mkdtempSync(join(tmpdir(), "poker-coach-resident-library-"));
  try {
    mkdirSync(join(dir, "valid-shape"));
    mkdirSync(join(dir, "unrelated"));
    writeFileSync(join(dir, "valid-shape", "riverline-study.json"), "{}");
    writeFileSync(join(dir, "unrelated", "analysis.json"), "{}");
    writeFileSync(join(dir, "random.txt"), "{}");
    assert.deepEqual(residentStudyCandidates(dir), [join(dir, "valid-shape")]);
    assert.throws(() => readResidentStudy(join(dir, "valid-shape")));
  } finally {
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      if (f.isDirectory()) {
        for (const child of readdirSync(join(dir, f.name)))
          unlinkSync(join(dir, f.name, child));
        rmdirSync(join(dir, f.name));
      } else unlinkSync(join(dir, f.name));
    }
    rmdirSync(dir);
  }
});
test("resident street bet labels retain actual 33 and 75 percent despite prior street investment", () => {
  const ctx = nodeActionSizeContext("native-general-postflop-paged/8", {
    actor: 0,
    potBb: 33.2,
    investedBb: [6.6, 6.6],
    streetInvestedBb: [0, 0],
  });
  assert.match(actionLabel("Bet(1096)", ctx), /10.96 bb.*33%/);
  assert.match(actionLabel("Bet(2490)", ctx), /24.9 bb.*75%/);
});

test("river equity uses opponent reach, ties and blocker exclusion; unknown never becomes zero", () => {
  const result = residentRiverEquity(
    [
      ["Ac", "Kd"],
      ["2c", "2d"],
      ["3c", "3d"],
    ],
    [
      ["Ac", "Jd"],
      ["9c", "9d"],
      ["8c", "8d"],
      ["7c", "7d"],
    ],
    [8, 0, 2],
    [2, 0, 8, 9],
    [0.9, 0.3, 0.4, 0.5],
    [1.2, 0, 2.1],
  );
  assert.ok(Math.abs(result[0]! - 5 / 12) < 1e-12);
  assert.equal(result[1], null);
  assert.ok(Math.abs(result[2]! - 0.75 / 2.1) < 1e-12);
});
