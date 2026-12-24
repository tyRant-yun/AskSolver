import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync, execFileSync } from "node:child_process";
import { restoreMenus } from "../../contracts/solver/resident-menus.ts";
import residentWorker from "../../contracts/solver/resident-worker.json";
import { compactFrame } from "../../src/modules/analysis/cpu-adapter.ts";
import { residentSettings } from "../../src/modules/analysis/gpu-adapter.ts";
import { newStudyDraft } from "../../src/modules/analysis/study-draft.ts";
import { freezeResidentFlop } from "../../runtime/engines/resident-flop.ts";

function fixture() {
  const d = structuredClone(newStudyDraft);
  Object.assign(d, { board: "2c 3d 7h", pot: "4", stack: "200" });
  for (const street of ["flop", "turn", "river"] as const)
    d.streetMenus[street] = [
      { bet: "", raise: "" },
      { bet: "", raise: "" },
    ];
  d.streetMenus.flop = [
    { bet: "10,25,jam-any", raise: "@1:2x" },
    { bet: "", raise: "@1:2x,jam-any" },
  ];
  return d;
}
const request = (draft = fixture()) =>
  residentSettings(draft, 2, 1024, true, "");

// Read the exact pinned pure-Python game, not the working copy and not CUDA.
// Tests actual legal menu/depth and fold-call edges without training a solver.
test(
  "pinned worker materializes explicit jam without replacing ordinary actions",
  {
    skip: !process.env.ASKSOLVER_CORE_REPO,
  },
  () => {
    const source = execFileSync(
      "git",
      [
        "-C",
        process.env.ASKSOLVER_CORE_REPO!,
        "show",
        residentWorker.mainlineWorkerSource + ":cuda/worker/game.py",
      ],
      { encoding: "utf8" },
    );
    const script =
      source +
      `
import sys
g = Game(json.loads(sys.stdin.read()))
assert g.targets(0,0,400,0,100,0) == [100,20000]   # 10% below minimum
assert g.targets(0,1,400,100,100,0) == [200,20000]
assert g.targets(0,0,400,200,100,1) == []          # cap, other seat
assert g.targets(0,1,400,200,100,1) == [20000]     # high SPR, cap reached
assert g.targets(1,1,400,200,100,1) == []          # other street
assert g.targets(0,1,400,20000,100,0) == []        # cannot raise a jam
assert g.targets(0,1,400,10000,10000,0) == [20000] # SPR + 2x + jam dedup
assert g.targets(1,1,400,10000,10000,1) == [20000] # auto independent
tree = Tree(g)
jam = dict(tree.trunk[0].edges)[20000]
assert [to for to,_ in tree.trunk[jam].edges] == [-2,-1]  # fold/call only
`;
    // The dataclass module and __file__ are provided exactly as for a regular module.
    const probe = spawnSync(
      process.env.PYTHON || "python",
      ["-c", "__file__='game.py'\n" + script],
      {
        input: freezeResidentFlop(request()).wire,
        encoding: "utf8",
      },
    );
    assert.ifError(probe.error);
    assert.equal(probe.status, 0, probe.stderr);
  },
);
