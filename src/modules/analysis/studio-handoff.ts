import { allCombos } from "../study/domain.ts";
import { favoriteDraft, readFavorite } from "./studio-favorites.ts";
import { sceneDecision } from "./studio-decision-plan.ts";
import { rememberTargets, restoreTargets } from "./studio-automatic.ts";
import { defaultPreset, seatOptions, snapshotFromLine, selectedBranches } from "./studio-presets.ts";
import { readPreflopTableContext } from "./preflop-table-context.ts";
import { customSnapshot } from "./studio-pair.ts";
import { archivePairLabel } from "./studio-archive-origin.ts";
import { parseRange } from "./range-text.ts";
import { loadedStep, type SceneStep } from "./studio-scene.ts";
import { slots, type StudioData, type Pair } from "./studio-session.ts";
import { validateRanges, type Slot } from "./studio-line.ts";
import { parseRangeSnapshot, type RangeSnapshot } from "./studio-snapshot.ts";
import { spotTableContext } from "./studio-scenario.ts";

type Draft = Parameters<typeof readFavorite>[0];
export type BoundLine = {
  data: StudioData;
  step: SceneStep;
  rangesOnly: boolean;
};

function samePath(a: RangeSnapshot, b: RangeSnapshot) {
  return (
    a.line === b.line &&
    a.table === b.table &&
    a.seats.oop === b.seats.oop &&
    a.seats.ip === b.seats.ip &&
    a.startStackCbb === b.startStackCbb &&
    a.potCbb === b.potCbb &&
    a.stackCbb === b.stackCbb &&
    JSON.stringify(a.history) === JSON.stringify(b.history)
  );
}
function sameSelection(a: RangeSnapshot, b: RangeSnapshot) {
  return (
    samePath(a, b) &&
    allCombos.every(
      (c) =>
        (a.oop[c] ?? 0) === (b.oop[c] ?? 0) &&
        (a.ip[c] ?? 0) === (b.ip[c] ?? 0),
    )
  );
}

// A final pair does not identify its discarded siblings or upstream ranges.
// Only a validated line or a replayed recipe can restore them.
export function lineFromScene(step: SceneStep): StudioData {
  const s = parseRangeSnapshot(step.snapshot);
  if (
    s.table === "9max" ||
    !(s.line === "srp" || s.line === "3bp" || s.line === "4bp")
  )
    throw Error("range-line-unsupported");
  const {
    seats: [first, second],
  } = spotTableContext(s);
  const selected: Slot =
    s.line === "srp" ? "call" : s.line === "3bp" ? "defend" : "last";
  let base = step.editingLine;
  if (!base && step.plan) {
    const { plan, form } = step;
    if (form.line === "custom") throw Error("range-line-unsupported");
    base = {
      pair: s.table === "6max" ? ([first, second] as Pair) : undefined,
      sizes: form.sizes,
      ranges: plan.branches,
      anchors: {},
      slot: selected,
    };
    for (const slot of ["call", "defend"] as const) {
      if (!plan.decisions[slot]) continue;
      const { request } = sceneDecision(form, plan, slot, 0);
      base = rememberTargets(
        { ...base, slot },
        base.ranges,
        form.curveMath ? request : { ...request, legacyCurves: true },
      );
    }
    base = { ...base, slot: selected };
  }
  if (!base) throw Error("range-line-unsupported");
  try {
    const [a, b] = selectedBranches(s.line);
    const [firstRange, secondRange] =
      s.seats.oop === first ? [s.oop, s.ip] : [s.ip, s.oop];
    const ranges = validateRanges({
      ...base.ranges,
      [a]: firstRange,
      [b]: secondRange,
    });
    const data = restoreTargets({ ...base, ranges });
    const restored = snapshotFromLine(data, slots[data.slot][1]);
    if (!sameSelection(s, restored)) throw Error("range-line-conflict");
    for (const slot of ["call", "defend"] as const) {
      const prior = base.automatic?.[slot]?.locks;
      if (prior && Object.keys(prior).length && !data.automatic?.[slot]?.locks)
        throw Error("range-line-conflict");
    }
    return data;
  } catch {
    throw Error("range-line-conflict");
  }
}

// Keep the original recipe only while its complete editor state still matches.
// Changing hidden siblings must not resurrect their previous targets on reopen.
export function sceneFromLine(data: StudioData, bound?: BoundLine): SceneStep {
  const snapshot = snapshotFromLine(data, slots[data.slot][1]);
  if (
    bound &&
    sameSelection(snapshot, bound.step.snapshot) &&
    bound.data.ranges === data.ranges &&
    bound.data.automatic === data.automatic &&
    JSON.stringify(bound.data.sizes) === JSON.stringify(data.sizes)
  )
    return bound.step;
  return { ...loadedStep(snapshot), editingLine: data };
}
export function currentStudyPair(d: Draft) {
  const ctx = readPreflopTableContext(d.preflopTableContext);
  const table = ctx?.table ?? "hu";
  const pos = ctx
    ? seatOptions(table, "srp").find(
        (p) => ctx.seats.includes(p.first) && ctx.seats.includes(p.second),
      )
    : undefined;
  const { first, second } = pos ?? defaultPreset(table);
  const weights = { oop: parseRange(d.oop), ip: parseRange(d.ip) };
  const snapshot = customSnapshot(
    { table, first, second, pot: d.pot, stack: d.stack },
    weights,
    true,
  );
  const label = archivePairLabel(d.preflopSource);
  if (label) snapshot.source = { kind: "imported", label };
  const step = loadedStep(snapshot);
  if (step.form.line === "custom")
    step.form = { ...step.form, pot: d.pot, stack: d.stack };
  return step;
}

export function draftFromScene(
  step: SceneStep,
  rangesOnly = false,
  unrakedCopy = false,
) {
  return favoriteDraft(
    step.snapshot,
    step.form.line === "custom" ? undefined : step.form,
    {
      rangesOnly,
      unrakedCopy,
      line: step.editingLine,
    },
  );
}

export async function sceneFromDraft(
  draft: Draft,
  purpose: "study" | "source-line" = "study",
) {
  const { snapshot, recipe, line, rangesOnly } = await readFavorite(
    draft,
    purpose,
  );
  const step = loadedStep(snapshot, recipe);
  if (line) attachLine(step, line);
  return { step, rangesOnly };
}

export function attachLine(step: SceneStep, line: StudioData) {
  const { snapshot } = step;
  const origin = snapshotFromLine(line, slots[line.slot][1]);
  if (!samePath(origin, snapshot)) throw Error("range-favorite-modified");
  for (const side of ["oop", "ip"] as const) {
    const manual = new Set(snapshot.overrides[side]);
    if (
      !allCombos.every(
        (c) =>
          manual.has(c) || (origin[side][c] ?? 0) === (snapshot[side][c] ?? 0),
      )
    )
      throw Error("range-favorite-modified");
  }
  step.editingLine = line;
}

export async function studyLine(draft: Draft): Promise<BoundLine> {
  const source = await sceneFromDraft(draft, "source-line");
  return { ...source, data: lineFromScene(source.step) };
}
