// Offline projection of researchService/observations receipts. Never crawl a workspace.
// node --import tsx scripts/site/export-sandbox.mts CAPTURE [--write]
// CAPTURE contains shared/*.input.json and run/{bb77,river-public}/*.json.
// Keep all raw observations, journals and .rls files OUTSIDE the public site.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { handClasses } from "../../src/modules/study/domain.ts";
import { groupPhysicalComboSlots } from "../../src/modules/analysis/combo-slot-matrix.ts";
import { comboKey } from "../../src/modules/analysis/workbench-data.ts";
import { actionDisplayOrder } from "../../src/modules/analysis/action-colors.ts";

const [src, mode, extra] = process.argv.slice(2);
assert(
  src && !extra && (!mode || mode === "--write"),
  "Expected a dedicated receipt directory and optional --write",
);
const root = resolve("site/samples");
const sha = (b: Buffer | string) =>
  createHash("sha256").update(b).digest("hex");
const input = (...names: string[]) =>
  readFileSync(join(src, ...names), "utf8").replaceAll("\r\n", "\n");
const read = (...names: string[]) => JSON.parse(input(...names));
const out = new Map<string, string>();
function emit(name: string, data: unknown, pretty = false) {
  assert(/^[a-z0-9.-]+$/.test(name) && !out.has(name));
  const text = JSON.stringify(data, null, pretty ? 2 : undefined) + "\n";
  assert(
    !/(?:[a-z]:[\\/]|file:|https?:|<|\\u00|token|session|\.rls\b)/i.test(
      text.replaceAll(source, ""),
    ),
    name,
  );
  out.set(name, text);
  return sha(text);
}

// This is the same 169-class vocabulary, physical suit grouping and action
// ordering as the workbench. The browser needs no desktop or compute imports.
const hands = Object.fromEntries(
  handClasses.map(({ label, combos }) => [
    label,
    groupPhysicalComboSlots(
      label,
      combos.map((combo) => ({ combo })),
    ).flatMap((group) => group.slots.map((s) => s.combo)),
  ]),
);
const cards = new Map(
  Object.values(hands)
    .flat()
    .map((c) => [comboKey(c), c]),
);
function displayCombo(combo: string) {
  const v = cards.get(comboKey(combo));
  assert(v);
  return v;
}
const product = "7fd65a13ed007f0edb495cbcc1a48840652fcf9d";
const core = "b193b65394d53584c357876bcde41afc24d7cbe3";
const references = {
  bb77: {
    dir: "bb77",
    doc: "bb-77",
    digest: "c127b2d3819084edfba5591975b07e56bc32c84c59044c261ce10d3ae7d35e07",
    names: [
      "start",
      "check",
      "small",
      "large",
      "check-bet",
      "check-jam",
      "small-jam",
      "large-jam",
      "to-turn",
      "large-turn",
      "checked-turn",
      "check-call-turn",
      "kc-check",
      "kc-bet",
      "kc-jam",
      "kc-check-bet",
      "kc-check-jam",
      "kc-call-river",
      "kc-x-river",
      "kc-xc-river",
      "kc-river",
      "river-check",
      "river-bet",
      "river-check-bet",
      "river-jam",
      "river-check-jam",
    ],
  },
  "river-lock": {
    dir: "river-public",
    doc: "river-lock",
    digest: "9c6ae0b59cf26996073976a9285ab8b3f6c353997a7bf79eb72dba25743bf702",
    names: ["start", "check", "bet", "check-bet", "check-jam", "vs-jam"],
  },
};
const source =
  "https://github.com/tyRant-yun/AskSolver/blob/05b2a41641a8cf23d44ea15fe049abd98c8f6d18/docs/examples/";
const pick = (obj: any, keys: string) =>
  Object.fromEntries(
    keys.split(" ").map((k) => {
      assert(Object.hasOwn(obj, k), k);
      return [k, obj[k]];
    }),
  );
function profile(snapshot: any) {
  const { node, reports } = snapshot;
  assert.equal(node.weighting, "compatible-joint-reach");
  assert.equal(node.units.ev, "display-bb");
  assert.equal(node.valueStatus, "ready");
  return {
    ...pick(node, "studyId absoluteReach ev eq frequencies"),
    rows: reports.map((s: any, seat: number) => {
      assert.equal(s.seat, seat);
      return s.rows.map((r: any) => [
        displayCombo(r.combo),
        r.reach,
        r.jointMass,
        r.eq,
        r.ev,
        r.strategy,
        r.actionEv,
      ]);
    }),
  };
}
function sheet(v: any) {
  assert(v.fixed);
  return {
    combo: v.combo ? displayCombo(v.combo) : null,
    ...pick(v, "nodeEv totalEv"),
    parts: v.parts.map((p: any) => pick(p, "action outcome probability ev")),
  };
}
function pair(p: any, r: any) {
  assert.equal(p.engineCommit, core);
  assert.equal(p.referenceStudyId, r.manifestSha256);
  assert.equal(p.referencePolicySha256, r.targetWitness.physicalPolicySha256);
  assert.equal(p.gameId, r.gameId);
  assert.equal(p.units, "centered-bb");
  assert(p.bothMet && p.version === "node-lock/2");
  const summary = (s: any) => ({
    ...pick(s, "rounds stop policySha256 targetMet"),
    halfPct: s.restricted.halfNashConvPctPot,
  });
  const views = p.nodes.map((n: any) => ({
    ...pick(n, "path actor actions potCbb callCbb"),
    ...Object.fromEntries(
      ["baseline", "locked"].map((k) => [
        k,
        {
          ...pick(n[k], "evBb frequencies"),
          // The paired UI uses centred payoffs, including for per-action EVs.
          rows: n[k].rows[n.actor].map((r: any) => [
            displayCombo(r.combo),
            r.reach,
            r.jointMass,
            null,
            r.evBb,
            r.strategy,
            r.actionEvBb,
          ]),
        },
      ]),
    ),
  }));
  return {
    ...pick(
      p,
      "version units referenceStudyId plan algorithm deltaBb deltaBoundsBb bothMet constraintSha256 reportSha256",
    ),
    baseline: summary(p.baseline),
    locked: summary(p.locked),
    views,
  };
}
const cases: Record<string, unknown> = {};
for (const [id, { dir, doc, digest, names }] of Object.entries(references)) {
  const get = (name: string) => read("run", dir, name + ".json");
  const plan = read("shared", id + ".input.json");
  assert.equal(emit(id + ".input.json", plan, true), digest);
  assert.deepEqual(get("preview").plan, plan);
  const ref = read("shared", id + ".receipt.json");
  const r = get("solve").result.receipt;
  assert.deepEqual(ref.receipt, r);
  assert.equal(ref.product, product);
  assert.equal(r.frozenSource.sourceCommit, core);
  assert.equal(r.targetWitness.verification.byteScope, "full-readback");
  const archive = (key: string) =>
    sha(
      readFileSync(
        join(src, "run", "synthetic", "research", "library", key + ".rls"),
      ),
    );
  assert.equal(ref.archiveSha256, archive(r.manifestSha256));
  const river = id === "river-lock";
  const paths: Record<string, unknown> = {};
  let lock, pairHash;
  if (river) {
    const d = get("agg-solve").result,
      t = d.quality.solution;
    assert.equal(d.referenceStudyId, r.manifestSha256);
    assert.equal(d.referencePolicySha256, r.targetWitness.physicalPolicySha256);
    assert.equal(get("compare-start").relation, "direct-derivation");
    assert.equal(ref.lock.sha256, archive(d.studyId));
    lock = {
      ...pick(d, "studyId constraintSha256 archiveBytes logicalPolicySha256"),
      archiveSha256: ref.lock.sha256,
      plan: get("agg-preview").plan,
      target: pick(t.targets[0], "reference target onReference achieved"),
      restrictedPct: t.restricted.halfNashConvPctPot,
      unlockedPct: t.unlocked.halfNashConvPctPot,
    };
    pairHash = emit("pair.json", pair(get("pair490-solve").result, r));
  } else {
    names.push(
      ...get("chance").result.cards.map(
        (c: any) => "turn-" + c.card.toLowerCase(),
      ),
    );
  }
  for (const name of names) {
    const frame = get(name),
      n = frame.node,
      l = n.ledgerFacts;
    assert.equal(n.studyId, r.manifestSha256);
    assert.equal(n.gameId, r.gameId);
    assert.equal(l.status, "verified");
    const key = name === "start" ? "root" : name;
    const labels = n.actions.map((a: string) =>
      a.replace(/^(bet|raise)-to:(\d+)$/, (_, k, num) => k + "(" + num + ")"),
    );
    const record: any = {
      id,
      key,
      ...pick(n, "path board kind actor potBb actions"),
      order: actionDisplayOrder(labels).map((a) => a.index),
      ...pick(l, "callCostBb remainingStacksBb history"),
      moves: l.actions.map((a: any) => pick(a, "toBb addedBb allIn")),
      original: profile(frame),
    };
    if (n.kind === "chance") {
      const q = get(name === "to-turn" ? "chance" : name + "-cards");
      assert.deepEqual(q.node.path, n.path);
      assert.equal(q.node.studyId, n.studyId);
      record.cards = q.result.cards.map((x: any) =>
        pick(x, "card probability actions frequencies ev eq"),
      );
    }
    if (river) {
      const derived = get("derived-" + name);
      assert.equal(derived.node.studyId, lock!.studyId);
      assert.equal(derived.node.gameId, n.gameId);
      for (const field of ["path", "actions", "actor", "board", "potBb"])
        assert.deepEqual(derived.node[field], n[field]);
      record.locked = profile(derived);
    }
    if (name === "turn-kc") {
      const range = get("Kc-range").contributions,
        combo = get("Kc-ev").result;
      for (const c of [range, combo]) {
        assert.equal(c.key, "study-" + n.studyId);
        assert.deepEqual(c.physicalPath, n.path);
      }
      record.breakdown = [sheet(range), sheet(combo)];
    }
    paths[key] = {
      path: n.path,
      sha256: emit(id + "-" + key + ".json", record),
    };
  }
  const counts = (s: any) =>
    pick(s, "inputCount effectiveCount blockedCount effectiveWeightedCombos");
  cases[id] = {
    source: source + doc + ".md",
    archiveSha256: ref.archiveSha256,
    ...pick(
      r,
      "manifestSha256 gameId archiveBytes nodes rounds stop scoreSource halfCbb targetCbb targetMet strategyEncoding",
    ),
    policySha256: r.targetWitness.physicalPolicySha256,
    ...pick(r.frozenSource, "algorithm inputSha256 topologySha256"),
    planSha256: digest,
    counts: [counts(ref.summary.oop), counts(ref.summary.ip)],
    lock,
    pairHash,
    paths,
  };
}
emit(
  "index.json",
  {
    format: 1,
    version: "0.5.0",
    product,
    core,
    units: {
      amount: "cbb",
      ev: "display-bb",
      frequency: "fraction",
      equity: "fraction",
      pairEv: "centered-bb",
    },
    weighting: "compatible-joint-reach",
    row: ["combo", "reach", "jointMass", "eq", "ev", "strategy", "actionEv"],
    hands,
    matrix: handClasses.map((h) => h.label),
    cases,
  },
  true,
);
if (mode) mkdirSync(root, { recursive: true });
for (const [name, text] of out) {
  const path = join(root, name);
  if (mode) writeFileSync(path, text);
  else
    assert.equal(
      readFileSync(path, "utf8").replaceAll("\r\n", "\n"),
      text,
      name,
    );
}
console.log(
  out.size +
    " public files " +
    (mode ? "exported" : "reproduced") +
    " from 2 public cases, 3 archives and 1 paired report",
);
