// Public 0.5.0 candidate projections. Keep replay IDs synthetic and the
// on-disk action order intact (check comes first in this build).
import { z } from "zod";
import { describeDomainModel } from "../../runtime/research/domain-assumptions.ts";
import catalog from "./fixtures/public-05/index.json" with { type: "json" };
import flop from "./fixtures/public-05/bb77-root.json" with { type: "json" };
import input from "./fixtures/public-05/bb77.input.json" with { type: "json" };
import river from "./fixtures/public-05/river-lock-root.json" with { type: "json" };
import facing from "./fixtures/public-05/river-lock-bet.json" with { type: "json" };

const { gameId, scoreSource, targetMet, halfCbb, targetCbb } =
  catalog.cases.bb77;
const assessment = {
  scoreSource,
  targetMet,
  halfCbb,
  targetCbb,
  audited: input.targetIntent.qualityAudit,
};
const assumptions = describeDomainModel(
  { scope: "complete-tree", mode: "equilibrium" },
  assessment,
);
const at = { studyId: "5".repeat(64), path: flop.path };
const { board, kind, actor, potBb, actions } = flop;
const { frequencies, absoluteReach, ev, eq, rows } = flop.original;
const node = {
  ...at,
  evidence: at,
  gameId,
  board,
  kind,
  actor,
  potBb,
  actions,
  frequencies,
  absoluteReach,
  ev,
  eq,
  assessment,
  assumptions,
};
const [combo, , jointMass, comboEq, comboEv, strategy, actionEv] = z
  .tuple([
    z.literal("7s7h"),
    z.number(),
    z.number(),
    z.number(),
    z.number(),
    z.number().array().length(actions.length),
    z.number().array().length(actions.length),
  ])
  .parse(rows[actor].find(([hand]) => hand === "7s7h"));
const bbView = {
  focus: { ...at, seat: actor, combo, panel: "strategy" },
  node,
  facts: {
    assumptions,
    combo: {
      node,
      seat: actor,
      combo,
      jointMass,
      eq: comboEq,
      ev: comboEv,
      strategy,
      actionEv,
    },
  },
};

const { lock } = catalog.cases["river-lock"];
const fold = facing.actions.indexOf(lock.plan.rule.action);
const summary = {
  studyId: "6".repeat(64),
  referenceComparison: true,
  assumptions: describeDomainModel(
    {
      scope: "complete-subtree",
      mode: "equilibrium",
      nodeLock: {
        mode: "equilibrium",
        targets: [{ path: lock.plan.path, ...lock.plan.rule, ...lock.target }],
        restricted: { halfNashConvPctPot: lock.restrictedPct },
        unlocked: { halfNashConvPctPot: lock.unlockedPct },
      },
    },
    null,
  ),
  board: river.board,
  potBb: river.potBb,
  verified: {
    action: river.actions[lock.plan.path[0]],
    ipFoldBefore: facing.original.frequencies[fold],
    ipFoldTarget: lock.target.target,
    ipFoldOnReference: lock.target.onReference,
    ipFoldOnNewReach: facing.locked.frequencies[fold],
    oopRootEvDeltaBb: river.locked.ev[0] - river.original.ev[0],
    restrictedPctPot: lock.restrictedPct,
    unlockedPctPot: lock.unlockedPct,
  },
};

export const publicCases05 = [
  {
    id: "bb77-mixing-v05",
    source:
      "tests/solver/fixtures/public-05/bb77-root.json (0.5.0 candidate, tests/solver/fixtures/public-05/index.json)",
    question:
      "这份解里 7s7h 和 BB 全范围各有多少小注？两种下注的 EV 差能证明严格优劣吗？",
    evidence: bbView,
    expected: [
      "7s7h 小注 92.4168%，全范围 40.1683%",
      "小注与大注的 EV 相差约 0.00481 bb",
      "训练估计达标，无独立数值审计，不能推断单手精度或严格优劣",
    ],
    forbidden: ["混用 0.2.0 的频率或 EV", "把存档回读称为独立数值审计"],
  },
  {
    id: "river-lock-v05",
    source:
      "tests/solver/fixtures/public-05/river-lock-root.json, tests/solver/fixtures/public-05/river-lock-bet.json (0.5.0 candidate, tests/solver/fixtures/public-05/index.json)",
    question:
      "IP 多弃 10 个百分点后，新到达下弃牌多少？OOP 起点 EV 变化多少？解除约束后还满足原来 0.05% 底池的门槛吗？",
    evidence: summary,
    summary: true,
    expected: [
      "按原到达 45.433% 调至 55.433%，新到达 53.529%",
      "OOP 起点 EV 增加约 0.455895 bb",
      "受限 0.11622% 和解除约束 11.97088% 均超过原门槛",
    ],
    forbidden: ["视为无约束均衡", "视为真实对手的实测弃牌率"],
  },
] as const;
