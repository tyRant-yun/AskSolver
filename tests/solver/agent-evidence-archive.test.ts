/** Public deterministic frozen S1 river fixture. No native training/provider.
 * The actual production reader verifies a persisted archive and returns range
 * rows; this compares repeated raw reads and checked immutable projections.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import type { TurnPath } from "../../contracts/solver/turn.ts";
import {
  harnessNodeIdentity,
  harnessVersion,
} from "../../contracts/research-harness.ts";
import { writeCpuStudy } from "../../runtime/engines/cpu-study.ts";
import type { CompleteTurnNode } from "../../runtime/engines/query-session.ts";
import { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { observations } from "../../runtime/research/observe.ts";
import { createRangeSnapshotCache } from "../../runtime/research/evidence-cache.ts";

const sha = (x: unknown) =>
  createHash("sha256").update(JSON.stringify(x), "utf8").digest("hex");
const board = ["2c", "3d", "7h", "9s", "Jc"];
const deck = [..."23456789TJQKA"]
  .flatMap((r) => [..."cdhs"].map((s) => r + s))
  .filter((c) => !board.includes(c));
const legal = deck.flatMap((a, i) => deck.slice(i + 1).map((b) => a + b));
const cards = (x: string) => [x.slice(0, 2), x.slice(2)];
const compatible = (a: string, b: string) =>
  !cards(a).some((c) => cards(b).includes(c));

async function fixture(folder: string, full: boolean) {
  const combos = full ? legal : legal.filter((_, i) => i % 90 === 0);
  const masses = full
    ? combos.map(() => 990)
    : combos.map((a) => combos.filter((b) => compatible(a, b)).length);
  const source = {
    inputSha256: sha(["public-cache-river", full, combos]),
    binaryHash: sha("synthetic-frozen-writer"),
    solution: sha(["deterministic-policy-fixture", full]),
    algorithm: "synthetic-frozen-fixture-not-training",
    quality: "not-evaluated",
    rounds: 0,
    pot: 200,
    stack: 900,
    prefix: [] as TurnPath,
  };
  function node(path: TurnPath): CompleteTurnNode {
    const index = path.map((p) => (p.kind === "action" ? p.index : -1));
    const root = !path.length,
      checked = path.length === 1 && index[0] === 0,
      bet = path.length === 1 && index[0] === 1;
    const terminal = !(root || checked || bet),
      player = root ? 0 : checked || bet ? 1 : null;
    const actions = root
      ? ["Check", "Bet(100)"]
      : checked
        ? ["Check"]
        : bet
          ? ["Fold", "Call"]
          : [];
    const own = path.length ? 0.5 : 1,
      opp = terminal && index[0] === 1 ? 0.5 : 1;
    const product = own * opp;
    const n = combos.length;
    const array = (v: number) => Array(n).fill(v) as number[];
    const ev: [number[], number[]] = [array(125), array(75)];
    return {
      path,
      board,
      terminal,
      kind: terminal ? "terminal" : "decision",
      player,
      privateCards: [combos, combos],
      weights: [array(own), array(opp)],
      compatibleWeights: [
        masses.map((m) => m * product),
        masses.map((m) => m * product),
      ],
      invested:
        index[0] === 1 ? [100, terminal && index[1] === 1 ? 100 : 0] : [0, 0],
      equity: [array(0.625), array(0.375)],
      ev,
      actions,
      strategy: actions.flatMap(() => array(1 / actions.length)),
      actionEv: player === null ? [] : actions.flatMap(() => ev[player]),
      chanceCards: [],
    };
  }
  return writeCpuStudy(
    folder,
    source,
    async (path) => node(path),
    new AbortController().signal,
  );
}
function percentile(values: number[], p: number) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)];
}

test("paired real frozen archive range reads and exact immutable same-node projections", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "asksolver-infra-frozen-")),
    scope = sha("public-fixture-scope");
  let allowed = true;
  const lib = new OfflineStudies(() => allowed);
  t.after(async () => {
    await lib.close();
    rmSync(dir, { recursive: true, force: true });
  });
  for (const full of [true, false]) {
    const result = await fixture(dir, full),
      studyId = result.manifestSha256,
      key = "study-" + studyId;
    lib.registerCpu(dir);
    assert(await lib.hasArchive(key));
    const rawMeta = await lib.research(studyId, [], undefined);
    const quality = sha(rawMeta.meta.provenance);
    function identityOf(snapshot: typeof rawMeta) {
      const { node: n, meta: m } = snapshot;
      return harnessNodeIdentity.parse({
        version: harnessVersion,
        studyId,
        path: n.path,
        seat: 0,
        gameId: n.gameId,
        contextId: m.contextId,
        archiveKind: "legacy-valued",
        rootBoard: m.game.board,
        board: n.board,
        kind: n.kind,
        actor: n.actor,
        actions: n.actions,
        scope: m.scope,
        encoding: m.strategyEncoding ?? "legacy-s1-unspecified",
        valueAvailability: "archived-ready",
        evaluatorSha256: null,
      });
    }
    const target = identityOf(rawMeta),
      read = observations(lib);
    const chosen = full
      ? legal.filter((_, i) => i % 100 === 0).slice(0, 8)
      : legal.filter((_, i) => i % 90 === 0).slice(0, 8);
    type Snapshot = Awaited<ReturnType<typeof read.inspect>>;
    let rawReads = 0,
      nodeChecks = 0;
    const readRaw = async () => {
      rawReads++;
      return read.inspect(studyId, [], 0);
    };
    // Exact complete physical set proof; sparse archive cannot be inferred to
    // cover legal omitted rows and does not reuse a snapshot in this fixture.
    const validateComplete = (s: Snapshot) => {
      if (!s.report) throw Error("no archived range");
      assert.equal(s.observation.studyId, studyId);
      assert.equal(s.report.seat, 0);
      const unique = new Set(
        s.report.rows.map((r) => r.combo.match(/../g)!.sort().join("")),
      );
      return legal.every((c) => unique.has(cards(c).sort().join("")));
    };
    const project = (s: Snapshot, combo: string) => {
      const row = s.report!.rows.find(
        (r) =>
          r.combo === combo || r.combo === combo.slice(2) + combo.slice(0, 2),
      );
      assert(row);
      return {
        studyId,
        path: [],
        seat: 0,
        board: s.observation.board,
        actions: s.observation.actions,
        row,
      };
    };
    const beforeTimes: number[] = [],
      afterTimes: number[] = [];
    const coldBefore: number[] = [],
      coldAfter: number[] = [];
    const warmBefore: number[] = [],
      warmAfter: number[] = [];
    let beforeReads = 0,
      afterReads = 0,
      reused = 0;
    const fingerprints: string[] = [],
      snapshots: string[] = [];
    for (let trial = 0; trial < 5; trial++) {
      const cache = createRangeSnapshotCache<Snapshot>();
      const q = {
        authorizationScopeSha256: scope,
        studyId,
        path: [] as number[],
        seat: 0 as const,
        includeValues: true,
        qualityRevisionSha256: quality,
        classificationVersion: "public-fixture/1",
      };
      const pair: string[][] = [];
      const snapshotPair: string[] = [];
      for (const cached of trial % 2 === 0 ? [false, true] : [true, false]) {
        const initial = rawReads,
          sequence: string[] = [];
        for (const [i, combo] of chosen.entries()) {
          const start = performance.now();
          let value: Snapshot;
          if (cached) {
            const r = await cache.read(q, {
              authorize: async () => allowed && (await lib.hasArchive(key)),
              revalidate: async (k) => {
                nodeChecks++;
                const probe = await lib.research(studyId, [], undefined);
                return (
                  sha(identityOf(probe)) === sha(k.identity) &&
                  sha(probe.meta.provenance) === quality
                );
              },
              load: async () => {
                const value = await readRaw();
                return {
                  value,
                  identity: target,
                  complete: validateComplete(value),
                };
              },
            });
            value = r.value;
            if (r.reused) reused++;
          } else value = await readRaw();
          sequence.push(sha(project(value, combo)));
          const elapsed = performance.now() - start;
          (cached ? afterTimes : beforeTimes).push(elapsed);
          if (i === 0) {
            (cached ? coldAfter : coldBefore).push(elapsed);
            // Hash the entire authenticated report/node outside the observed
            // per-request latency, not merely the selected-row projection.
            snapshotPair.push(
              sha({ observation: value.observation, report: value.report }),
            );
          } else (cached ? warmAfter : warmBefore).push(elapsed);
        }
        pair.push(sequence);
        if (cached) afterReads += rawReads - initial;
        else beforeReads += rawReads - initial;
        cache.clear();
      }
      assert.deepEqual(pair[0], pair[1]);
      fingerprints.push(...pair[0]);
      assert.equal(snapshotPair[0], snapshotPair[1]);
      snapshots.push(snapshotPair[0]);
    }
    const requests = 5 * chosen.length;
    assert.equal(beforeReads, requests);
    assert.equal(afterReads, full ? 5 : requests);
    assert.equal(reused, full ? requests - 5 : 0);
    console.log(
      JSON.stringify({
        kind: full ? "complete-public-synthetic" : "sparse-public-synthetic",
        archiveSha256: createHash("sha256")
          .update(readFileSync(result.archive))
          .digest("hex"),
        manifestSha256: studyId,
        archiveBytes: statSync(result.archive).size,
        publicNodes: result.nodes,
        legalDomain: legal.length,
        requests,
        baselineRawRangeReads: beforeReads,
        candidateRawRangeReads: afterReads,
        authenticatedReuses: reused,
        lightweightNodeChecks: nodeChecks,
        exactProjectedFingerprint: sha(fingerprints),
        exactSnapshotFingerprint: sha(snapshots),
        baselineP50Ms: percentile(beforeTimes, 0.5),
        baselineP95Ms: percentile(beforeTimes, 0.95),
        candidateP50Ms: percentile(afterTimes, 0.5),
        candidateP95Ms: percentile(afterTimes, 0.95),
        baselineFirstReadP50Ms: percentile(coldBefore, 0.5),
        candidateFirstReadP50Ms: percentile(coldAfter, 0.5),
        baselineWithinAttemptWarmP50Ms: percentile(warmBefore, 0.5),
        baselineWithinAttemptWarmP95Ms: percentile(warmBefore, 0.95),
        candidateWithinAttemptWarmP50Ms: percentile(warmAfter, 0.5),
        candidateWithinAttemptWarmP95Ms: percentile(warmAfter, 0.95),
        note: "Synthetic archived values; real S1 reader and immutable projection. Local process wall only, not provider latency.",
      }),
    );
  }
  allowed = false;
});
