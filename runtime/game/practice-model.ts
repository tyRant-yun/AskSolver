import type { PairedResult } from "../../contracts/research-paired-report.ts";
import { practicalCombo } from "../../engines/policy-core/practical.ts";
import type { PracticeRoot } from "../../src/modules/play/practice.ts";
import {
  modelExperimentVersion,
  type DeviationReadout,
} from "../../src/modules/play/practice-experiment.ts";
import { PracticeMiss, type StudyReadout } from "./practice-study.ts";
import { splitCombo } from "./practice-deal.ts";

type Node = {
  path: (number | string)[];
  board: string[];
  potCbb: number;
  callCbb: number;
  actions: string[];
};

// Projection only. The trusted research service's readOpponentReceipt verifies
// the entire job, plan, audit and engine evidence before we see this object.
// This feature can be absent on a host that only supports node-lock/2.
export type VerifiedModel = Pick<
  PairedResult,
  | "jobId"
  | "evidenceSha256"
  | "actor"
  | "referenceStudyId"
  | "referencePolicySha256"
  | "gameId"
  | "contextId"
  | "sourceKind"
  | "inputSha256"
  | "sourceRounds"
  | "referenceRoot"
  | "mode"
  | "rootBoard"
  | "rootPotCbb"
  | "effectiveStackCbb"
  | "units"
> & {
  version: typeof modelExperimentVersion;
  modelSha256: string;
  plan: {
    rule: { inspect: { index: number }; model: { overrides: unknown[] } };
  };
  selection: {
    nodes: number;
    siteOffset: number;
    sites: (Node & { modelReach: number; affected: number })[];
    scenarios: { affected: number; unreachableRows: number }[];
  };
  inspection:
    | (Node & {
        total: number;
        offset: number;
        affected: number;
        before: number[];
        after: number[];
        rows: {
          combo: string;
          blocked: boolean;
          share: number;
          locked: boolean;
          before: number[];
          after: number[];
        }[];
      })
    | null;
  baseline: { policySha256: string };
  variants: { scale: number; policySha256: string }[];
  hero:
    | (Node & {
        actor: 0 | 1;
        paidCbb: [number, number];
        baseBb: number;
        rows: {
          combo: string;
          blocked: boolean;
          source: number[];
          reach: number[];
          actionEvBb: (number[] | null)[];
        }[];
      })
    | null;
};

function requireModel(ok: unknown): asserts ok {
  if (!ok)
    throw new PracticeMiss(
      "mismatch",
      "偏差模型、原档策略、情景或实际金额不一致",
    );
}
const key = (combo: string) => practicalCombo(splitCombo(combo));
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

export function modelTarget(root: PracticeRoot, p: VerifiedModel) {
  const { selection, inspection: page, actor } = p;
  const i = p.plan.rule.inspect.index;
  const scenario = selection.scenarios[i];
  if (
    !page ||
    selection.nodes !== 1 ||
    selection.siteOffset !== 0 ||
    selection.sites.length !== 1 ||
    page.offset !== 0 ||
    page.rows.length !== page.total ||
    scenario?.unreachableRows !== 0
  )
    throw new PracticeMiss(
      "mismatch",
      "只支持单一偏差节点、同一页含全部组合的实验。请在研究中核对目标、页码和强度。",
    );
  const site = selection.sites[0];
  requireModel(
    p.units === "centered-bb" &&
      site.modelReach > 0 &&
      same(page.path, site.path) &&
      same(page.board, site.board) &&
      same(page.actions, site.actions) &&
      page.potCbb === site.potCbb &&
      page.callCbb === site.callCbb &&
      page.affected === scenario.affected &&
      site.affected === scenario.affected,
  );
  const combos = new Set(page.rows.map((x) => key(x.combo)));
  requireModel(
    combos.size === page.total &&
      Object.keys(root.ranges[actor]).every((x) => combos.has(x)),
  );
  // A manual lock can equal the original row. Only persist actual changes.
  const rows = page.rows
    .filter((r) => !same(r.before, r.after))
    .map((r) => {
      requireModel(!r.blocked && r.share > 0 && r.locked);
      return { combo: r.combo, reference: r.before, fixed: r.after };
    });
  requireModel(rows.length === page.affected);
  if (!rows.length)
    throw new PracticeMiss(
      "mismatch",
      "所选情景没有改变对手频率，请改选有效强度或直接用同档策略",
    );
  // HU starts at zero commitments. At the acting seat, the opponent has
  // committed exactly callCbb more, including any matched previous streets.
  const own = (page.potCbb - root.potCbb - page.callCbb) / 2;
  const paidCbb: [number, number] =
    actor === 0 ? [own, own + page.callCbb] : [own + page.callCbb, own];
  requireModel(
    Number.isSafeInteger(own) &&
      own >= 0 &&
      paidCbb.every((x, s) => x <= root.stacksCbb[s]),
  );
  const { path, board, actions, potCbb, callCbb } = page;
  return {
    identity: {
      modelSha256: p.modelSha256,
      scenario: i,
      scale: p.variants[i].scale,
    },
    target: { path, board, actions, potCbb, paidCbb, actor, rows },
    change: {
      path,
      callCbb,
      actions: actions.map((label, k) => ({
        label,
        before: page.before[k],
        after: page.after[k],
      })),
    },
  };
}

// This protocol reports per-hand action values from the current node, while
// aggregate payoffs and node-lock/2 rows use a centered starting pot. Check
// baseBb against the hero's actual cumulative cost before comparing net EVs.
export function modelValues(
  p: VerifiedModel,
  combo: string,
  source: Pick<StudyReadout, "path" | "actions">,
): DeviationReadout {
  const { hero, variants } = p;
  if (!hero || !same(hero.path, source.path)) return { kind: "not-reported" };
  const row = hero.rows.find((r) => key(r.combo) === combo);
  if (!row) return { kind: "not-reported" };
  requireModel(
    !row.blocked &&
      hero.actor !== p.actor &&
      hero.baseBb === (p.rootPotCbb / 2 + hero.paidCbb[hero.actor]) / 100 &&
      row.source.length === source.actions.length &&
      row.source.every(
        (f, k) => Math.abs(f - source.actions[k].frequency) <= 1e-6,
      ),
  );
  // Scale zero can itself include manual overrides. It is only a reference
  // if the realized policy really equals the baseline and there are no locks.
  const original = variants.findIndex(
    (v) => v.scale === 0 && v.policySha256 === p.baseline.policySha256,
  );
  if (original < 0 || p.plan.rule.model.overrides.length)
    return { kind: "not-reported" };
  const values = (i: number) => {
    if (!(row.reach[i] > 0)) return null;
    const a = row.actionEvBb[i];
    requireModel(a && a.length === source.actions.length);
    return a.map((x) => x - hero.baseBb);
  };
  const beforeBb = values(original),
    afterBb = values(p.plan.rule.inspect.index);
  return beforeBb && afterBb
    ? { kind: "response", beforeBb, afterBb }
    : { kind: "unreachable" };
}
