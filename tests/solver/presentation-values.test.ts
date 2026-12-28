import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { operations } from "../../contracts/research.ts";
import { comboHand } from "../../src/modules/analysis/workbench-data.ts";
import { actualPresentation, matchesProofFocus } from "../../src/modules/analysis/presentation.ts";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { ArchivedStudyView } from "../../contracts/solver/offline-turn-source.ts";
import { verifiedPreviousValues } from "../../src/modules/analysis/archive-query.ts";
import {
  loadedHarnessIdentity,
  matchesPresentation,
  previousPresentationValues,
  target,
} from "../../src/modules/analysis/presentation.ts";

const {
  rootStrategy: base,
  rootValues: ready,
  rootEquity: eq,
  childStrategy: child,
} = JSON.parse(
  readFileSync(
    new URL(
      "../fixtures/policy-ui/public-root-and-river.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as Record<string, ArchivedStudyView>;
const combo = ready.rows![0].combo;
const focus = {
  studyId: ready.identity,
  path: [],
  seat: 0 as const,
  panel: "strategy" as const,
  combo,
};
const command = target.parse({
  id: randomUUID(),
  study: ready.key,
  initialPath: "",
  seat: 0,
  panel: "strategy",
  combo,
});

test("matrix cells require the verified class without silently choosing a suit", () => {
  const hand=comboHand(combo);
  const other=hand==="AA"?"77":"AA";
  const identity=loadedHarnessIdentity(base)!;
  const panel="lineage" as const;
  const proofTarget={identity,panel,hand};
  const cell={...command,combo:undefined,hand,panel,proofTarget};
  assert.ok(target.safeParse(cell).success);
  assert.ok(matchesPresentation(base,cell));
  assert.equal(target.safeParse({...cell,hand:other}).success,false);
  assert.equal(target.safeParse({...cell,combo}).success,false);
  assert.equal(target.safeParse({...cell,hand:"KAo"}).success,false);
  assert.deepEqual(actualPresentation(proofTarget,identity,{panel,hand}),proofTarget);
  assert.equal(actualPresentation(proofTarget,identity,{panel,hand:other}),undefined);
  assert.equal(actualPresentation(proofTarget,identity,{panel,hand,combo}),undefined);
  assert.equal(matchesProofFocus({...focus,panel,combo:undefined,hand},proofTarget),true);
  assert.equal(matchesProofFocus({...focus,panel,combo:undefined,hand:other},proofTarget),false);
  assert.equal(matchesProofFocus({...focus,panel,hand},proofTarget),false);
});

test("a repeat strategy location needs the actual visible selection, including job result and physical combo", () => {
  assert.equal(previousPresentationValues(ready, focus, command), ready);
  assert.equal(
    previousPresentationValues(ready, focus, {
      ...command,
      seat: undefined,
      combo: combo.slice(2) + combo.slice(0, 2),
    }),
    ready,
  );
  for (const current of [
    null,
    { ...focus, path: [1] },
    { ...focus, seat: 1 as const },
    { ...focus, combo: undefined },
    { ...focus, combo: ready.rows![1].combo },
  ])
    assert.equal(
      previousPresentationValues(ready, current, command),
      undefined,
    );
  for (const next of [
    { ...command, study: "study-" + "b".repeat(64) },
    { ...command, seat: 1 as const },
    { ...command, initialPath: "0.0" },
    { ...command, combo: ready.rows![1].combo },
  ])
    assert.equal(previousPresentationValues(ready, focus, next), undefined);
  assert.equal(previousPresentationValues(base, focus, command), undefined);
});

test("require a fresh matching read and preserve exact EV/EQ without upgrading deferred proof", () => {
  const proofTarget = {
    identity: loadedHarnessIdentity(base)!,
    panel: "strategy" as const,
    combo,
  };
  const typed = target.parse({ ...command, proofTarget });
  const values = verifiedPreviousValues(
    base,
    previousPresentationValues(ready, focus, typed),
  );
  assert.ok(values);
  assert.deepEqual(values.rows, ready.rows);
  assert.deepEqual(values.study.evBb, ready.study.evBb);
  assert.deepEqual(values.study.equity, ready.study.equity);
  assert.equal(matchesPresentation(base, typed), true);
  assert.equal(matchesPresentation(values, typed), false);
  assert.equal(
    matchesPresentation(values, {
      ...typed,
      proofTarget: { ...proofTarget, identity: loadedHarnessIdentity(ready)! },
    }),
    true,
  );
  const onlyEq = verifiedPreviousValues(base, eq);
  assert.equal(onlyEq?.study.valueStatus, "equity-ready");
  assert.ok(onlyEq?.rows?.every((row) => row.evBb === null));
  for (const next of [
    undefined,
    child,
    { ...base, player: 1 as const },
    { ...base, publicBoard: [] },
    { ...base, study: { ...base.study, actions: ["fold"] } },
    { ...base, study: { ...base.study, contextId: "a".repeat(64) } },
    { ...base, study: { ...base.study, path: [0, 0, "2c"] } },
    { ...base, rows: base.rows!.map((row) => ({ ...row, compatibleMass: 0 })) },
    { ...base, rows: base.rows!.map((row) => ({ ...row, allocation: [0] })) },
  ])
    assert.equal(verifiedPreviousValues(next, ready), undefined);
});

test("each supported decision panel binds the actual rendered panel and selected hand", () => {
  const identity = loadedHarnessIdentity(base)!;
  for (const panel of ["ranges","composition","lineage","strategy"] as const) {
    const input = {panel, studyId:base.identity,path:[],seat:0,combo};
    assert.ok(operations["view.show"].safeParse(input).success);
    const proofTarget = {panel,identity,combo};
    assert.ok(target.safeParse({...command,panel,proofTarget}).success);
    assert.deepEqual(actualPresentation(proofTarget,identity,{panel,combo}),proofTarget);
    assert.equal(actualPresentation(proofTarget,identity,{panel:"ev",combo}),undefined);
    assert.equal(actualPresentation(proofTarget,identity,{panel}),undefined);
  }
});

test("stored metrics also require the same physical source and strategy", () => {
  const strategy = {
    ...base,
    study: {
      ...base.study,
      profile: "stored-values/1" as const,
      valueStatus: "stored-deferred" as const,
    },
  };
  const stored = {
    ...ready,
    study: {
      ...ready.study,
      profile: "stored-values/1" as const,
      valueStatus: "stored-ready" as const,
      evaluation: undefined,
    },
  };
  assert.deepEqual(verifiedPreviousValues(strategy, stored)?.rows, ready.rows);
  assert.equal(verifiedPreviousValues(strategy, ready), undefined);
  assert.equal(verifiedPreviousValues(base, stored), undefined);
});
