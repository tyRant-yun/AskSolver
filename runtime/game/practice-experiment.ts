import { z } from "zod";
import type { PublicObservation } from "../../engines/policy-core/live.ts";
import { practicalCombo } from "../../engines/policy-core/practical.ts";
import type { GameAction } from "../../src/modules/play/domain.ts";
import type { PracticeRoot } from "../../src/modules/play/practice.ts";
import {
  actionLabel,
  actionPrice,
  practiceSeat,
} from "../../src/modules/play/practice-evidence.ts";
import {
  frozenExperiment,
  modelExperimentVersion,
  type FrozenExperiment,
  type DeviationReadout,
} from "../../src/modules/play/practice-experiment.ts";
import { modelTarget, modelValues } from "./practice-model.ts";
import { readPairedReceipt } from "../research/paired-evidence.ts";
import { hash } from "../store.ts";
import type { PracticeOptions } from "./practice-gateway.ts";
import { PracticeMiss, type StudyReadout } from "./practice-study.ts";
import { splitCombo } from "./practice-deal.ts";

const success = z.object({
  ok: z.literal(true),
  data: z.object({
    status: z.literal("succeeded"),
    jobId: z.string().uuid(),
    result: z.unknown(),
  }),
});
const normalized = (combo: string) => practicalCombo(splitCombo(combo));
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const identical = (a: number[], b: number[]) =>
  a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) <= 1e-6);
function match(ok: unknown): asserts ok {
  if (!ok)
    throw new PracticeMiss(
      "mismatch",
      "偏差实验、原档、物理组合或行动条件不一致",
    );
}

// Only an authorized job.get inside this workspace returns a trusted experiment.
// Keep the full response (which contains answers) out of the live player.
async function receipt(
  options: PracticeOptions,
  root: PracticeRoot,
  jobId: string,
) {
  const { readExperiment: read, verifyModelReceipt: verify } = options;
  if (!read)
    throw new PracticeMiss("unavailable", "当前主机没有连接本机偏差实验");
  const job = success.safeParse(await read(jobId));
  if (!job.success || job.data.data.jobId !== jobId)
    throw new PracticeMiss("unavailable", "偏差实验未完成或不属于本工作区");
  const raw = job.data.data.result;
  const model = z
    .object({ version: z.literal(modelExperimentVersion) })
    .safeParse(raw);
  if (model.success && !verify)
    throw new PracticeMiss("unavailable", "当前主机没有连接多情景模型核验器");
  const p = model.success ? verify!(jobId, raw) : readPairedReceipt(jobId, raw);
  match(
    p.jobId === jobId &&
      (p.version === modelExperimentVersion) === model.success,
  );
  const study = root.study;
  match(
    study &&
      p.referenceStudyId === study.studyId &&
      p.referencePolicySha256 === study.policySha256 &&
      p.gameId === study.gameId &&
      p.contextId === study.contextId &&
      p.sourceKind === study.sourceKind &&
      p.inputSha256 === (study.inputSha256 ?? null) &&
      p.sourceRounds === (study.rounds ?? null),
  );
  if (p.mode !== "response" || p.referenceRoot.length !== 0)
    throw new PracticeMiss(
      "mismatch",
      "仅支持从原档起点计算的固定对手最佳回应实验",
    );
  match(
    same(p.rootBoard, root.board) &&
      p.rootPotCbb === root.potCbb &&
      root.stacksCbb.every((x) => x === p.effectiveStackCbb),
  );
  return p;
}
function freeze(root: PracticeRoot, p: Awaited<ReturnType<typeof receipt>>) {
  const selected =
    p.version === modelExperimentVersion ? modelTarget(root, p) : null;
  const constraints =
    p.version === modelExperimentVersion ? [selected!.target] : p.constraints;
  const targets = constraints.map((t) => {
    match(
      t.actor === p.actor &&
        same(
          [...root.board, ...t.path.filter((x) => typeof x === "string")],
          t.board,
        ) &&
        t.potCbb === root.potCbb + t.paidCbb[0] + t.paidCbb[1] &&
        t.paidCbb.every((x, i) => x <= root.stacksCbb[i]),
    );
    return {
      path: t.path,
      board: t.board,
      actions: t.actions,
      potCbb: t.potCbb,
      paidCbb: t.paidCbb,
      rows: t.rows.map(({ combo, reference, fixed }) => {
        const key = normalized(combo);
        match(
          root.ranges[t.actor][key] > 0 &&
            !splitCombo(key).some((c) => t.board.includes(c)),
        );
        return { combo: key, reference, fixed };
      }),
    };
  });
  const frozen = frozenExperiment.parse({
    ref: {
      version: p.version,
      ...selected?.identity,
      jobId: p.jobId,
      evidenceSha256: p.evidenceSha256,
      actor: p.actor,
      sites: targets.length,
      rows: targets.reduce((sum, t) => sum + t.rows.length, 0),
    },
    targets,
  });
  return { frozen, change: selected?.change };
}
export async function loadExperiment(
  options: PracticeOptions,
  root: PracticeRoot,
  jobId: string,
  evidenceSha256?: string,
) {
  try {
    const p = await receipt(options, root, jobId);
    if (evidenceSha256 !== undefined)
      match(p.evidenceSha256 === evidenceSha256);
    const { frozen, change } = freeze(root, p);
    if (p.version === modelExperimentVersion) {
      match(change);
      return { frozen, changes: [change] };
    }
    const changes = p.constraints.map((site) => {
      const node = p.nodes.find((n) => same(n.path, site.path));
      const before = node?.source.frequencies,
        after = node?.fixed.onReference;
      match(
        before &&
          after &&
          before.length === site.actions.length &&
          after.length === site.actions.length,
      );
      return {
        path: site.path,
        callCbb: site.callCbb,
        actions: site.actions.map((label, i) => ({
          label,
          before: before[i],
          after: after[i],
        })),
      };
    });
    return { frozen, changes };
  } catch (error) {
    if (error instanceof PracticeMiss) throw error;
    throw new PracticeMiss(
      "mismatch",
      "无法核实偏差实验的版本、完整回执或策略",
    );
  }
}

type Site = Pick<
  FrozenExperiment["targets"][number],
  "board" | "actions" | "potCbb" | "paidCbb"
>;
function position(
  root: PracticeRoot,
  s: PublicObservation,
  site: Site,
  labels: string[],
) {
  // B's paidCbb is cumulative. The table's bets reset on a street change.
  match(
    same(site.board, s.board) &&
      site.potCbb === s.pot &&
      same(site.actions, labels) &&
      site.paidCbb.every((x, i) => x === root.stacksCbb[i] - s.stacks[i]),
  );
}

export function experimentPolicy(
  frozen: FrozenExperiment,
  root: PracticeRoot,
  s: PublicObservation,
  own: readonly string[],
  path: (number | string)[] | undefined,
  row: { actions: GameAction[]; frequencies: number[] },
) {
  match(path && s.actor === frozen.ref.actor);
  const site = frozen.targets.find((t) => same(t.path, path));
  if (!site) return row;
  position(
    root,
    s,
    site,
    row.actions.map((a) => actionLabel(actionPrice(s, a))),
  );
  const combo = practicalCombo(own);
  const r = site.rows.find((x) => x.combo === combo);
  if (!r) return row; // The experiment leaves all unselected hands exactly as archived.
  match(identical(r.reference, row.frequencies));
  return {
    actions: row.actions,
    frequencies: r.fixed,
    method: "experiment" as const,
  };
}

// Read only a finished hand's own public node and combo from a verified report.
// No original-study EV is graded against a changed opponent. Display both
// reports on a centered-bb basis, only for rows with positive reach.
export async function experimentReview(
  options: PracticeOptions,
  root: PracticeRoot,
  frozen: FrozenExperiment,
  s: PublicObservation,
  own: readonly string[],
  source: StudyReadout,
): Promise<DeviationReadout> {
  try {
    const result = await receipt(options, root, frozen.ref.jobId);
    match(hash(freeze(root, result).frozen) === hash(frozen));
    const seat = practiceSeat(s.actor),
      combo = practicalCombo(own);
    if (result.version === modelExperimentVersion) {
      if (seat === result.actor) {
        const target = frozen.targets.find((t) => same(t.path, source.path));
        if (!target) return { kind: "unchanged" };
        position(
          root,
          s,
          target,
          source.actions.map((a) => a.label),
        );
        const row = target.rows.find((r) => r.combo === combo);
        if (!row) return { kind: "unchanged" };
        match(
          identical(
            row.reference,
            source.actions.map((a) => a.frequency),
          ),
        );
        return { kind: "frequency", frequencies: row.fixed };
      }
      const { hero } = result;
      if (!hero || !same(hero.path, source.path))
        return { kind: "not-reported" };
      match(
        hero.actor === seat &&
          hero.callCbb === hero.paidCbb[1 - seat] - hero.paidCbb[seat],
      );
      position(
        root,
        s,
        hero,
        source.actions.map((a) => a.label),
      );
      return modelValues(result, combo, source);
    }
    const node = result.nodes.find((n) => same(n.path, source.path));
    if (!node) return { kind: "not-reported" };
    match(node.actor === seat && node.kind === "decision");
    position(
      root,
      s,
      node,
      source.actions.map((a) => a.label),
    );
    const find = (key: "source" | "baseline" | "locked") => {
      const rows = node[key].rows[seat].filter(
        (r) => normalized(r.combo) === combo,
      );
      match(rows.length === 1);
      return rows[0];
    };
    const ref = find("source");
    match(
      ref.status === "live" &&
        ref.strategy &&
        identical(
          ref.strategy,
          source.actions.map((a) => a.frequency),
        ),
    );
    if (seat === result.actor) {
      const row = frozen.targets
        .find((t) => same(t.path, source.path))
        ?.rows.find((r) => r.combo === combo);
      return row
        ? { kind: "frequency", frequencies: row.fixed }
        : { kind: "unchanged" };
    }
    function values(key: "baseline" | "locked") {
      const row = find(key);
      if (
        row.blocked ||
        row.status !== "live" ||
        !(row.jointMass > 0) ||
        !(row.reach > 0)
      )
        return null;
      match(row.actionEvBb && row.actionEvBb.length === source.actions.length);
      return row.actionEvBb;
    }
    const beforeBb = values("baseline"),
      afterBb = values("locked");
    return beforeBb && afterBb
      ? { kind: "response", beforeBb, afterBb }
      : { kind: "unreachable" };
  } catch {
    return { kind: "unavailable" };
  }
}
