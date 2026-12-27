import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callResearch, researchTools } from "../../../runtime/agent/client.ts";
import { configureGoResearch } from "../../../runtime/go-research.ts";
import { evidenceCards } from "../../../runtime/research/agent-visuals.ts";
import { evidenceTarget } from "../../../src/modules/analysis/evidence-target.ts";
import assert from "node:assert/strict";
import { openBench, studies } from "./public-studies.mts";
import type { LocalView } from "../../../runtime/research/embedded.ts";
import {
  loadedHarnessIdentity,
  matchesPresentation,
} from "../../../src/modules/analysis/presentation.ts";

// Run explicitly with the public W1 fixtures. Never silently skip missing data.
test("W1 • discovery, desktop, assistant and Full agree on a cold managed strategy archive", async (t) => {
  assert(
    !process.env.ASKSOLVER_RESEARCH_FILE &&
      !process.env.RIVERLINE_RESEARCH_FILE,
  );
  const directory = mkdtempSync(join(tmpdir(), "coach-migration-"));
  const attach = configureGoResearch({ directory, product: true });
  const b = await openBench(["turn", "flop"]);
  try {
    const studyId = studies.turn.id,
      root = { studyId, path: [] },
      key = "study-" + studyId;
    const focus = {
      ...root,
      seat: 1 as const,
      combo: "QcAc",
      panel: "strategy",
    };
    const current: LocalView = {
      focus,
      revision: "start",
      show: async () => {
        throw Error("unexpected display");
      },
    };
    const ok = async (name: string, input: unknown, local?: LocalView) => {
      const r = await b.service.call(name, input, false, local);
      assert(r.ok, name + " " + (!r.ok ? r.code : ""));
      return r.data as any;
    };
    await t.test(
      "discovery finds eligible closed managed sources without claiming that their metrics are ready",
      async () => {
        const global = await ok("capabilities.get", {});
        assert(global.operations.includes("range.equity"));
        assert.equal(global.fixedPolicyEquity.available, false);
        assert.equal(global.fixedPolicyEquity.verification, "on-open");
      },
    );
    await t.test(
      "per-study discovery authenticates the archive even before node.inspect",
      async () => {
        const cold = await ok("capabilities.get", {}, current);
        assert.equal(cold.fixedPolicyEquity.available, true);
        assert(!cold.operations.includes("combo.contributions"));
        assert(!cold.presentation.panels.includes("ev"));
        const selected = await ok("capabilities.get", { studyId });
        assert.deepEqual(selected.fixedPolicyEquity, cold.fixedPolicyEquity);
        const other = await b.service.call(
          "capabilities.get",
          { studyId: studies.flop.id },
          false,
          current,
        );
        assert(!other.ok && other.code === "INFORMATION_RESTRICTED");
      },
    );
    await t.test(
      "both seats match the physical archive including deferred and non-actor values",
      async () => {
        const view = await ok("view.current", {}, current);
        assert.equal(view.node.actor, 0);
        assert.equal(view.facts.combo.strategy, null);
        for (const seat of [0, 1] as const) {
          const combo = seat ? "QcAc" : "7d7h",
            target = { ...root, seat, combo };
          const deferred = await ok("combo.inspect", target);
          assert.equal(deferred.ev, null);
          assert.equal(deferred.node.policyLayout, "policy-lossless-1");
          const visual = evidenceCards();
          visual.collect("combo.inspect", deferred);
          if (seat === 0) {
            const item = visual.items[0];
            assert(
              item.kind === "strategy" && item.contributionsAvailable === false,
            );
          } else assert.equal(visual.items.length, 0);
          assert.equal(deferred.node.valueStatus, "deferred");
          const ref = await b.reference("turn", [], seat);
          const expected = ref.rows.find((r) => r.combo === combo)!;
          const values = await ok("combo.inspect", {
            ...target,
            includeValues: true,
          });
          const screen = await b.desktop(
            key,
            "",
            seat,
            combo,
            new AbortController().signal,
          );
          const shown = screen.rows.find((r) => r.combo === combo)!;
          assert.deepEqual(
            loadedHarnessIdentity(screen),
            values.node.harnessIdentity,
          );
          assert.equal(values.node.harnessIdentity.seat, seat);
          assert.equal(values.node.harnessIdentity.actor, 0);
          assert(expected.jointMass > 0);
          for (const k of ["ev", "eq", "jointMass"] as const) {
            assert.equal(typeof values[k], "number");
            assert(Math.abs(values[k] - expected[k]!) < 1e-6, k);
          }
          assert.deepEqual(values.strategy, expected.strategy);
          assert.equal(shown.evBb, values.ev);
          assert.equal(shown.equity, values.eq);
          if (seat) assert.equal(values.actionEv, null);
        }
      },
    );
    await t.test(
      "non-actor strategy view binds the requested seat without claiming its actions",
      async () => {
        const target = await ok("view.show", focus, {
          ...current,
          authorizationScopeSha256: "a".repeat(64),
          guardRead: () => {},
          signal: new AbortController().signal,
          show: async (display) => {
            assert.equal(display.proofTarget?.identity.seat, 1);
            assert.equal(display.proofTarget?.identity.actor, 0);
            const real = await b.desktop(key, "", 1);
            const command = { id: crypto.randomUUID(), ...display };
            assert(matchesPresentation(real, command));
            assert(!matchesPresentation(await b.desktop(key, "", 0), command));
            return {
              status: "shown",
              panel: display.panel,
              seat: display.seat,
              combo: display.combo,
            };
          },
        });
        assert.equal(target.seat, 1);
      },
    );
    for (const street of ["turn", "flop"] as const)
      await t.test(
        street + " • report capabilities do not imply EV attribution",
        async () => {
          const id = studies[street].id,
            target = { studyId: id, path: [0, 0] };
          const node = await ok("node.inspect", target);
          assert.equal(node.kind, "chance");
          const screen = await b.desktop(
            "study-" + id,
            await b.indices(id, [0, 0]),
            null,
          );
          const cap = await ok("capabilities.get", { studyId: id });
          assert.equal(
            cap.presentation.panels.includes("report"),
            screen.study.reports,
          );
          assert(!cap.operations.includes("combo.contributions"));
          assert(cap.operations.includes("chance.report"));
          const report = await ok("chance.report", target);
          const cards = report.result.cards as {
            card: string;
            probability: number;
          }[];
          const sides = await Promise.all(
            ([0, 1] as const).map((seat) =>
              b.reference(street, target.path, seat),
            ),
          );
          assert.equal(cards.length, 52 - node.board.length);
          assert.equal(new Set(cards.map((c) => c.card)).size, cards.length);
          // A physical card cannot be in both private hands of a compatible
          // deal. Marginal blocked masses are disjoint. No extra renormalizing.
          for (const { card, probability } of cards) {
            assert(!node.board.includes(card));
            const dead = sides.reduce(
              (sum, s) =>
                sum +
                s.rows
                  .filter((r) => r.combo.includes(card))
                  .reduce((v, r) => v + r.jointMass, 0) /
                  s.jointMass,
              0,
            );
            const expected = (1 - dead) / (52 - node.board.length - 4);
            assert.equal(typeof probability, "number");
            assert(
              Math.abs(expected - probability) < 1e-7,
              card + " " + expected + " " + probability,
            );
          }
          const visuals = evidenceCards();
          visuals.collect("chance.report", report);
          const v = visuals.items[0];
          assert(v.kind === "chance");
          assert.equal(v.cards.length, cards.length);
          if (!screen.study.reports) {
            assert.equal(report.result.coverage, "physical-deals");
            assert.equal(evidenceTarget(v), undefined);
            const show = await b.service.call(
              "view.show",
              { ...target, panel: "report" },
              false,
              current,
            );
            assert(!show.ok && show.code === "REPORT_UNAVAILABLE");
          }
        },
      );
    if (process.platform === "win32")
      await t.test(
        "MCP desktop pipe • read-only discovery, cross-street menu, revoke",
        async () => {
          const close = await attach(b.service);
          try {
            b.service.access.set("read");
            const tools = await researchTools();
            assert(tools.some((t) => t.name === "chance.report"));
            assert(tools.some((t) => t.name === "range.equity"));
            assert(
              !tools.some(
                (t) =>
                  t.name === "constraint.preview" ||
                  t.name === "combo.contributions",
              ),
            );
            const report = await callResearch("chance.report", {
              studyId,
              path: [0, 0],
            });
            assert(report.ok);
            assert.equal((report.data as any).result.cards.length, 48);
            b.service.access.set("off");
            const stale = await callResearch("node.inspect", root);
            assert(!stale.ok && stale.code === "AUTH_UNAVAILABLE");
          } finally {
            await close();
          }
        },
      );
  } finally {
    await b.close();
    delete process.env.ASKSOLVER_RESEARCH_FILE;
    rmSync(directory, { recursive: true, force: true });
  }
});
