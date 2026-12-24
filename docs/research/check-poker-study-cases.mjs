// Static manifest/provenance check only. No model, solver, runtime or network.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../../", import.meta.url));
const suite = JSON.parse(
  readFileSync(new URL("./poker-study-cases.v1.json", import.meta.url), "utf8"),
);
const listIds = (list, label) => {
  const ids = new Set(list.map((x) => x.id));
  assert.equal(ids.size, list.length, label + " duplicate IDs");
  for (const id of ids) assert.match(id, /^[a-z0-9][a-z0-9-]*$/);
  return ids;
};
const pinnedSource = (source) => {
  assert.match(source.sourceCommit, /^[a-f0-9]{40}$/);
  assert.match(source.path, /^(docs\/|site\/media\/|skills\/|runtime\/|tests\/|contracts\/)/);
  assert.ok(!source.path.includes(".."));
  return execFileSync("git", ["show", source.sourceCommit + ":" + source.path], {
    cwd, encoding: "utf8",
  });
};

assert.equal(suite.schemaVersion, 1);
assert.equal(suite.state, "candidate-spec-not-executed");
const sourceIds = listIds(suite.sources, "sources");
const theoryIds = listIds(suite.theoryReferences, "theories");
const trackIds = listIds(suite.tracks, "tracks");
const scenarioIds = listIds(suite.scenarios, "scenarios");
listIds(suite.chains, "chains");
listIds(suite.fixtureBacklog, "fixture backlog");
assert.equal(trackIds.size, 7);
const allTurns = suite.chains.flatMap((c) => c.turns);
listIds(allTurns, "turns");
const sources = Object.fromEntries(suite.sources.map((s) => [s.id, pinnedSource(s)]));
const bb = sources.bb77;
const lock = sources["river-lock"];
const eq = JSON.parse(sources["river-equity"]);
const row = (doc, label) => {
  const line = doc.split(/\r?\n/).find((l) => l.startsWith("| ") && l.includes(label));
  assert.ok(line, "Missing source row: " + label);
  return line.split("|").slice(2, -1).map((s) => Number.parseFloat(s.trim()));
};
const firstNumber = (doc, pattern) => {
  const match = doc.match(pattern);
  assert.ok(match, "Missing source value: " + pattern);
  return Number(match[1]);
};
const small = row(bb, "(25%)");
const large = row(bb, "(75%)");
const check = row(bb, "过牌 / Check");
const oldFold = row(lock, "按原到达加权");
const newFold = row(lock, "按各自到达加权");
const rootBet = row(lock, "OOP 下注 15 bb");
const rootEv = row(lock, "OOP 起点 EV");
const ref = {
  bb77: {
    "range.bet25": small[0], "range.bet75": large[0], "range.check": check[0],
    "combo.bet25": small[1], "combo.bet75": large[1], "combo.check": check[1],
    "combo.ev.bet25": small[2], "combo.ev.bet75": large[2], "combo.ev.check": check[2],
    bet25MinusBet75: small[2] - large[2],
    "physicalHalfNashConv.cbb": firstNumber(bb, /半 NashConv 为 ([\d.]+) cbb/),
    "physicalHalfNashConv.pctPot": firstNumber(bb, /底池的 ([\d.]+)%/),
    "combo7s7d.bet25": firstNumber(bb, /换成 7♠7♦，小注频率变为 \*\*([\d.]+)%/),
  },
  "river-lock": {
    "reference.fold": oldFold[0], "target.fold": oldFold[1],
    "achieved.fold": newFold[1],
    "before.bet": rootBet[0], "after.bet": rootBet[1],
    "before.ev": rootEv[0], "after.ev": rootEv[1],
    "delta.ev": rootEv[1] - rootEv[0],
    achievedMinusReference: newFold[1] - oldFold[0],
    achievedMinusOnReference: newFold[1] - oldFold[1],
    restrictedHalfNashConv: firstNumber(lock, /半 NashConv 占起始底池的 ([\d.]+)%/),
    unlockedHalfNashConv: firstNumber(lock, /解除约束后为 ([\d.]+)%/),
    originalTrainingEstimate: firstNumber(lock, /训练估计阈值（([\d.]+) cbb/),
  },
  "river-equity": {
    "combo.eq": eq.eq, "combo.check": eq.comboStrategy[eq.actions.indexOf("check")],
    "combo.bet": eq.comboStrategy[eq.actions.findIndex((a) => a.startsWith("bet-to:"))],
    "combo.ev.check": eq.actionEv[eq.actions.indexOf("check")],
    "combo.ev.bet": eq.actionEv[eq.actions.findIndex((a) => a.startsWith("bet-to:"))],
    "combo.ev": eq.ev,
  },
};
assert.ok(Math.abs(eq.comboStrategy.reduce((sum, probability, i) => (
  sum + probability * eq.actionEv[i]
), 0) - eq.ev) < 1e-10, "Source combination EV accounting mismatch");

const statuses = new Set([
  "published-summary", "published-summary-partial", "published-receipt",
  "negative-control", "hypothetical-observation", "fixture-needed",
]);
const readOperations = new Set([
  "view.current", "node.inspect", "combo.inspect", "range.report",
  "node.compare", "theory.lookup", "theory.search", "chance.report", "combo.contributions",
]);
const topics = new Set([
  "ev", "mixing", "pot-odds", "defense", "blockers", "realization", "sizing",
  "reach", "node-lock",
]);
const usedTracks = new Set();
let numericChecks = 0;
for (const t of suite.tracks) {
  assert.ok(t.theoryRefs.every((id) => theoryIds.has(id)));
  assert.ok(t.topics.every((topic) => topics.has(topic)));
  assert.ok(t.data.length && t.negative);
}
for (const s of suite.scenarios) assert.ok(sourceIds.has(s.source));
for (const t of allTurns) {
  assert.ok(scenarioIds.has(t.scenario) && t.contextChange && t.question, t.id);
  assert.ok(statuses.has(t.status), t.id);
  assert.ok(t.allowedUncertainty.length && t.forbidden.length, t.id);
  for (const k of ["facts", "theory", "hypothesis", "control"]) {
    assert.ok(Array.isArray(t.answer[k]) && t.answer[k].length, t.id + "." + k);
  }
  for (const id of t.tracks) {
    assert.ok(trackIds.has(id), t.id + ": unknown track " + id);
    usedTracks.add(id);
  }
  for (const trace of t.expectedTrace) {
    assert.ok(readOperations.has(trace.operation), "Only read operations allowed");
    assert.ok((trace.alternatives ?? []).every((op) => readOperations.has(op)));
    assert.ok(Object.hasOwn(suite.traceContract.requirements, trace.required));
    assert.ok((trace.topics ?? []).every((topic) => topics.has(topic)));
  }
  const uniqueChecks = new Set();
  for (const v of t.numericChecks) {
    assert.ok(!uniqueChecks.has(v.name), t.id + ": duplicate check");
    uniqueChecks.add(v.name);
    assert.ok(Number.isFinite(v.expected) && Number.isFinite(v.tolerance) && v.tolerance >= 0);
    const actual = v.source === "user-specified-toy"
      ? 100 * t.hypotheticalInput.observedActions / t.hypotheticalInput.opportunities
      : ref[v.source]?.[v.name];
    assert.ok(Number.isFinite(actual), t.id + ": missing source value " + v.name);
    assert.ok(Math.abs(actual - v.expected) <= v.tolerance,
      t.id + ": " + v.name + " expected " + v.expected + ", source " + actual);
    numericChecks++;
  }
}
assert.deepEqual(usedTracks, trackIds, "Uncovered research track");
console.log(JSON.stringify({
  result: "static-spec-and-source-values-verified",
  sources: sourceIds.size,
  tracks: trackIds.size,
  chains: suite.chains.length,
  turns: allTurns.length,
  numericChecks,
  candidateFixturesNeeded: suite.fixtureBacklog.length,
  modelEvalRun: false,
  solverRun: false,
}, null, 2));
