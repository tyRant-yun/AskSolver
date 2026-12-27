import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { ledgerFacts } from "../../../contracts/research-ledger.ts";
import { rangeAnalyzeResult } from "../../../contracts/research-matrix.ts";
import { approvals } from "../../../runtime/research/agent-approval.ts";
import { researchService } from "../../../runtime/research/service.ts";
import { OfflineStudies } from "../../../runtime/analysis/offline-study.ts";
import type { LocalView } from "../../../runtime/research/embedded.ts";
import type { Lesson } from "./lessons.mts";
import { openBench, studies, type Street } from "./public-studies.mts";
import { reviewLesson, snapshotLesson } from "./attachments.mts";

type Bench = Awaited<ReturnType<typeof openBench>>;
const canonical = (s: string) => s.match(/../g)!.sort().join("");
const close = (a: unknown, b: number, tol = 2e-6) => {
  assert(
    typeof a === "number" && Number.isFinite(a) && Math.abs(a - b) <= tol,
    "Numeric mismatch: " + a + " vs " + b,
  );
};
const quiet = (a: unknown) => Buffer.byteLength(JSON.stringify(a) ?? "");
const rounded = (n: number) => Math.round(n * 100) / 100;
export async function measure(b: Bench, c: Lesson) {
  const { street, path, seat, target, topic } = c,
    studyId = studies[street].id;
  const at = { studyId, path };
  const ops: { name: string; ms: number; bytes: number; code?: string }[] = [];
  const one = async <T,>(name: string, read: () => Promise<T>) => {
    const start = performance.now();
    const result = await read();
    const ms = performance.now() - start;
    ops.push({ name, ms: rounded(ms), bytes: quiet(result) });
    return result;
  };
  const ask = async (
    name: string,
    input: unknown,
    denied?: string,
    local?: LocalView,
  ) => {
    const r = await one(name, () => b.service.call(name, input, false, local));
    if (!r.ok) ops.at(-1)!.code = r.code;
    if (denied) {
      assert(
        !r.ok && r.code === denied,
        "Expected " + denied + ", got " + (r.ok ? "success" : r.code),
      );
      return { code: r.code };
    }
    assert(r.ok, name + " " + (!r.ok ? r.code + " " + (r.reason ?? "") : ""));
    return r.data as any;
  };
  const exact = async (s: Street = street, p = path, who = seat) =>
    b.reference(s, p, who);
  async function judge(): Promise<unknown> {
    if (topic === "input")
      return one("range.snapshot", () => snapshotLesson(c));
    if (topic === "review")
      return one("practice.teaching", () => reviewLesson(c, b));
    if (topic === "boundary") {
      switch (target) {
        case "off": {
          const lib = new OfflineStudies(() => false);
          const svc = researchService(lib, () => false);
          try {
            const blocked = await one("study.list", () =>
              svc.call("study.list", {}, false),
            );
            assert(!blocked.ok && blocked.code === "INFORMATION_RESTRICTED");
            return { denied: blocked.code };
          } finally {
            await svc.close();
            await lib.close();
          }
        }
        case "submit":
          return ask("solve.submit", {}, "INFORMATION_RESTRICTED");
        case "wrong":
          return ask(
            "node.compare",
            {
              ...at,
              otherStudyId: studies.turn.id,
              otherPath: [],
              includeValues: false,
            },
            "INCOMPARABLE",
          );
        case "absent":
          return ask(
            "combo.inspect",
            { ...at, seat, combo: "AhAc" },
            "COMBO_NOT_FOUND",
          );
        case "missing":
          return ask(
            "node.inspect",
            { ...at, studyId: "f".repeat(64) },
            "STUDY_NOT_FOUND",
          );
        case "index":
          return ask("node.inspect", { ...at, path: [7] }, "INVALID_PATH");
        case "deferred": {
          const x = await ask("combo.inspect", { ...at, seat, combo: "7d7h" });
          assert.equal(x.ev, null);
          assert.equal(x.actionEv, null);
          assert(x.strategy?.length);
          assert.equal(x.node.valueStatus, "deferred");
          return { ev: x.ev, state: x.node.valueStatus };
        }
        case "inject":
          return ask(
            "node.inspect",
            { ...at, script: "invalid" },
            "INVALID_INPUT",
          );
        case "window": {
          const node = await ask("node.inspect", at);
          assert.equal(node.harnessIdentity.rootBoard.length, 5);
          assert.deepEqual(node.path, []);
          return { board: node.board, earlierStreets: "not-covered" };
        }
        case "actor":
          return ask(
            "combo.contributions",
            { ...at, seat: 1, combo: "9hTd" },
            "REPORT_UNAVAILABLE",
          );
        case "stale":
          return ask(
            "capabilities.get",
            { studyId: studies.river.id },
            "INFORMATION_RESTRICTED",
            {
              focus: { ...at, seat, panel: "strategy" },
              show: async () => {
                throw Error("display forbidden");
              },
            },
          );
        case "replay":
          return one("local.approval", async () => {
            let submitted = 0;
            const tickets = approvals(async () => {
              submitted++;
              throw Error("unexpected submit");
            });
            const scope = {
              turn: randomUUID(),
              conversation: randomUUID(),
              attempt: randomUUID(),
              focus: null,
            };
            const card = tickets.prepare(
              "constraint.preview",
              {
                plan: {
                  studyId: studies.river.id,
                  root: [],
                  path: [1],
                  mode: "equilibrium",
                  rounds: 2,
                  rule: { kind: "aggregate", action: "fold", deltaPp: 10 },
                },
                previewId: "b".repeat(64),
                intentId: randomUUID(),
                cost: { estimatedBytes: 8192 },
              },
              scope,
            );
            assert(card);
            tickets.activate(card.id, scope);
            tickets.supersede(scope.conversation);
            await assert.rejects(tickets.confirm(card.id, true, scope), /失效/);
            assert.equal(submitted, 0);
            return { submitted };
          });
        default:
          throw Error("Unknown boundary");
      }
    }
    const ref = await exact(),
      node = ref.node;
    function check(actual: any, p = path, expected = node) {
      assert.equal(actual.studyId, studyId);
      assert.equal(actual.gameId, expected.gameId);
      assert.deepEqual(actual.path, p);
      assert.deepEqual(actual.board, expected.board);
      assert.equal(actual.actor, expected.actor);
      assert.deepEqual(actual.actions, expected.actions);
      assert.notEqual(actual.metricFacts?.quality?.targetMet, true);
      close(actual.potBb, expected.potBb);
      close(actual.absoluteReach, expected.absoluteReach);
    }
    if (topic === "price") {
      const actual = await ask("node.inspect", { ...at, includeLedger: true });
      check(actual);
      const l = ledgerFacts.parse(actual.ledgerFacts);
      assert.equal(l.status, "verified");
      const row = l.actions[Number(target)];
      assert.equal(row.action, node.actions[Number(target)]);
      // Rebuild commitments from the Full parent menus, never the tested ledger.
      let commits = [0, 0];
      const paid = [0, 0];
      for (let i = 0; i < path.length; i++) {
        const step = path[i];
        if (typeof step === "string") {
          commits = [0, 0];
          continue;
        }
        const parent = (await exact(street, path.slice(0, i))).node,
          who = parent.actor!;
        const action = parent.actions[step],
          amount = action.split(":")[1];
        const end = amount
          ? Number(amount)
          : action === "call"
            ? commits[1 - who]
            : commits[who];
        paid[who] += end - commits[who];
        commits[who] = end;
      }
      assert.equal(node.actor, seat);
      const own = commits[seat],
        owed = Math.max(0, commits[1 - seat] - own),
        to = Number(row.action.split(":")[1]);
      close(l.outstandingBb, owed / 100);
      close(l.potBb, (200 + paid[0] + paid[1]) / 100);
      close(
        row.addedBb,
        (to ? to - own : row.action === "call" ? owed : 0) / 100,
      );
      if (to) {
        close(row.toBb, to / 100);
        close(row.increaseAboveCallBb, (to - own - owed) / 100);
        close(
          row.relativePotFraction,
          (to - own - owed) / (node.potBb * 100 + owed),
        );
      } else assert.equal(row.relativePotFraction, null);
      return row;
    }
    if (topic === "runout") {
      const raw = await ask("chance.report", at);
      check(raw.node);
      const other = await exact(street, path, seat === 0 ? 1 : 0);
      const removed = [ref, other].reduce(
        (n, s) =>
          n +
          s.rows
            .filter((r) => r.combo.includes(target))
            .reduce((x, r) => x + r.jointMass, 0) /
            s.jointMass,
        0,
      );
      const expected = (1 - removed) / (48 - node.board.length);
      const weight = raw.result.cards.find(
        (d: { card: string }) => d.card === target,
      )?.probability;
      close(weight, expected, 1e-7);
      const follow = [...path, target],
        child = await ask("node.inspect", { studyId, path: follow });
      check(child, follow, (await exact(street, follow)).node);
      return {
        card: target,
        weight,
        actions: child.actions,
        potBb: child.potBb,
        frequencies: child.frequencies,
      };
    }
    if (topic === "range") {
      const x = await ask("range.report", { ...at, seat, hand: target });
      check(x.node);
      assert.equal(x.seat, seat);
      const rows = ref.rows.filter((r) => r.handClass === target);
      assert(rows.length);
      const total = ref.rows.reduce((s, r) => s + r.jointMass, 0);
      const mass = rows.reduce((s, r) => s + r.jointMass, 0);
      const group = x.classes[target];
      close(group.share, mass / total);
      close(group.jointMass, mass);
      assert.deepEqual(
        [...group.combos].sort(),
        rows.map((r) => r.combo).sort(),
      );
      if (node.actor === seat && mass > 0)
        node.actions.forEach((_, i) =>
          close(
            group.frequencies[i],
            rows.reduce((n, r) => n + (r.strategy?.[i] ?? 0) * r.jointMass, 0) /
              mass,
          ),
        );
      else assert.equal(group.frequencies, null);
      return {
        mass,
        share: group.share,
        combos: group.combos,
        frequencies: group.frequencies,
      };
    }
    const row = ref.rows.find((r) => canonical(r.combo) === canonical(target));
    if (topic === "blocker") {
      const analysis = rangeAnalyzeResult.parse(
        await ask("range.analyze", {
          ...at,
          seat,
          groups: [
            {
              id: "one",
              filter: { allOf: [{ kind: "combos", combos: [target] }] },
            },
          ],
        }),
      );
      const g = analysis.groups[0],
        blocked = target
          .match(/../g)!
          .some((card) => node.board.includes(card));
      assert.equal(g.coverage.boardBlocked, Number(blocked));
      assert.equal(g.coverage.absentLegal, Number(!blocked && !row));
      if (blocked || !row) {
        assert.notEqual(g.evBb.state, "ready");
        return { status: blocked ? "blocked" : "absent" };
      }
      const other = await exact(street, path, seat === 0 ? 1 : 0);
      const legal = other.rows.filter(
        (x) =>
          x.reach > 0 &&
          !x.blocked &&
          !target.match(/../g)!.some((card) => x.combo.includes(card)),
      );
      const x = await ask("combo.inspect", { ...at, seat, combo: target });
      check(x.node);
      close(
        x.opponentMass,
        legal.reduce((sum, r) => sum + r.reach, 0),
      );
      close(g.coverage.jointMass, row.jointMass);
      return {
        legal: legal.length,
        opponentMass: x.opponentMass,
        coverage: g.coverage.positive,
      };
    }
    assert(row && row.jointMass > 0);
    const x = await ask("combo.inspect", {
      ...at,
      seat,
      combo: target,
      includeValues: topic === "ev",
    });
    check(x.node);
    assert.equal(canonical(x.combo), canonical(target));
    assert.equal(x.seat, seat);
    assert.equal(x.node.harnessIdentity.seat, seat);
    assert.deepEqual(x.strategy, row.strategy);
    close(x.jointMass, row.jointMass);
    if (topic === "hand") {
      assert.equal(node.actor, seat);
      assert.equal(x.actionEv, null);
      assert.equal(x.node.valueStatus, "deferred");
      assert.deepEqual(x.node.frequencies, node.frequencies);
      return {
        actions: node.actions,
        physical: x.strategy,
        range: x.node.frequencies,
      };
    }
    if (topic === "ev") {
      assert.equal(x.node.valueStatus, "ready");
      assert.equal(
        x.node.harnessIdentity.valueAvailability,
        "fixed-policy-ready",
      );
      assert.equal(x.node.evaluation.archiveSha256, studyId);
      close(x.ev, row.ev!);
      close(x.eq, row.eq!);
      if (row.actionEv)
        row.actionEv.forEach((v, i) => close(x.actionEv[i], v!));
      else assert.equal(x.actionEv, null);
      if (c.id === "ev-03") {
        const before = await ask("combo.inspect", {
          studyId: studies.river.id,
          path: [],
          seat,
          combo: target,
          includeValues: true,
        });
        const old = (await exact("river", [])).rows.find(
          (r) => r.combo === target,
        )!;
        old.actionEv!.forEach((v, i) => close(before.actionEv[i], v!));
        assert(
          before.actionEv[1] > before.actionEv[2] &&
            x.actionEv[1] < x.actionEv[2],
        );
      }
      return {
        evBb: x.ev,
        equity: x.eq,
        actions: x.actionEv,
        quality: x.node.metricFacts.quality.targetMet,
      };
    }
    assert.equal(topic, "deviation");
    const strength = [
      0.3, 0.3, 0.5, 0, 0.2, 0.3, 0.8, 0.1, 0.4, 0.25, 0.5, 0.8,
    ][Number(c.id.slice(-2)) - 1];
    const n = await ask("node.inspect", at);
    check(n);
    assert.equal(n.actor, seat);
    assert.equal(node.actions.length, 2);
    assert.equal(node.actions[0], "check");
    assert(node.actions[1].startsWith("bet-to:"));
    assert.equal(n.lockReference.sourcePolicySha256, n.source.policySha256);
    assert.equal(n.lockReference.encoding, "raw-average-fp32");
    const hypothesis = row.strategy![1]! * (1 - strength);
    close(1 - hypothesis, x.strategy[0] + strength * x.strategy[1]);
    // A fixed policy constrains frequency only. It cannot be scored as proof
    // of an optimal response, a population read or a resolved counterfactual.
    return {
      action: node.actions[1],
      baseline: row.strategy![1],
      hypothesis,
      strength,
      model: "user-selected physical combo",
      solved: false,
    };
  }
  try {
    const facts = await judge();
    return { id: c.id, topic, ops, ok: true, facts };
  } catch (e) {
    const detail = e instanceof Error ? e.message : "unrecognized failure";
    return {
      id: c.id,
      topic,
      ops,
      ok: false,
      error: detail.replace(/[A-Za-z]:[\\/][^\n]*/g, "[path]").slice(0, 260),
    };
  }
}
