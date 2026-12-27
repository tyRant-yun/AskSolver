import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { studyMeta } from "../../contracts/solver/offline-study.ts";
import { archiveRaiseMenu } from "../../contracts/solver/raise-sizing.ts";
import { restoreMenus } from "../../contracts/solver/resident-menus.ts";
import { freezeResidentFlop } from "../../runtime/engines/resident-flop.ts";
import {
  actionPresentation,
  nodeActionSizeContext,
} from "../../src/modules/analysis/action-label.ts";
import { comboStrategyEntries } from "../../src/modules/analysis/combo-strategy.ts";
import { compactFrame } from "../../src/modules/analysis/cpu-adapter.ts";
import { residentSettings } from "../../src/modules/analysis/gpu-adapter.ts";
import {
  newStudyDraft,
  restoreStudyDraft,
} from "../../src/modules/analysis/study-draft.ts";
import {
  applyStreetMenuPreset,
  balancedTwoRaiseMenu,
  raiseSummary,
} from "../../src/modules/analysis/study-tree-presets.ts";

const bet = { action: "Bet", card: null };
const raise = { action: "Raise", card: null };
const deal = { action: "Deal", card: "9s" };
const fields = studyMeta.shape.spec.unwrap();
const cpu = (flop: string) => ({
  format: "riverline-study-streets/1",
  streetMenus: { flop },
});
function draft(size: string) {
  const d = {
    ...structuredClone(newStudyDraft),
    board: "2c 3d 7h",
    pot: "20",
    stack: "200",
    oop: "AcAd:100\n5c4c:100",
    ip: "KhKd:100\n8c8d:100",
  };
  d.streetMenus.flop[1].raise = "@2:" + size;
  return d;
}
function gpu(d: ReturnType<typeof draft>) {
  return freezeResidentFlop(residentSettings(d, 4, 2048, true, ""));
}
function facing(spec: Parameters<typeof archiveRaiseMenu>[0], amount: number) {
  return {
    actor: 1 as const,
    investedBb: [amount, 0],
    potBb: 20 + amount,
    raiseMenu: archiveRaiseMenu(spec, 3, 1, [bet]),
  };
}

test("CPU/GPU keep distinct inputs even where 60% and 3x both produce 45 bb", () => {
  for (const [input, size, action, other] of [
    ["60%", "60%", "Raise(2652)", "≈4.02×"],
    ["3x", "3×", "Raise(1980)", "≈39.8%"],
  ]) {
    const d = draft(input);
    const restored = restoreStudyDraft({
      ...d,
      streetMenus: JSON.stringify(d.streetMenus),
    });
    assert.equal(restored.streetMenus.flop[1].raise, "@2:" + input);
    const frozen = gpu(restored);
    const game = JSON.parse(frozen.wire);
    const spec = fields.parse(game);
    assert.equal("ranges" in spec, false);
    const replay = residentSettings(restored, 4, 2048, true, "");
    replay.input.streetMenus = restoreMenus(game);
    assert.equal(freezeResidentFlop(replay).inputSha256, frozen.inputSha256);
    for (const source of [cpu(compactFrame(restored).split("\n")[7]), spec]) {
      const same = actionPresentation("Raise(4500)", facing(source, 15));
      assert.equal(same.compactSize, size);
      const different = actionPresentation(action, facing(source, 6.6));
      assert.equal(different.compactSize, size);
      assert.ok(different.label.includes(other));
      assert.ok(different.label.includes("跟注后底池"));
    }
  }
  assert.notEqual(gpu(draft("60%")).inputSha256, gpu(draft("3x")).inputSha256);
  assert.notEqual(compactFrame(draft("60%")), compactFrame(draft("3x")));
});

test("preset, disabled fields, input variants and duplicate validation preserve the menu", () => {
  const d = draft("2.5×，60％");
  d.streetMenus.flop[0].raise = "@2:3X";
  const game = JSON.parse(gpu(d).wire);
  assert.deepEqual(
    game.streetMenus.flop.map((s: { raise: string }) => s.raise),
    ["3X", "2.5x,60%"],
  );
  assert.equal(
    compactFrame(d).split("\n")[7],
    "2/3300,7500/3300,7500/30000x/25000x,6000",
  );
  const before = d.streetMenus;
  const after = applyStreetMenuPreset(before, 0, balancedTwoRaiseMenu);
  assert.deepEqual(raiseSummary(after.flop), { cap: "2", sizes: "60% / 60%" });
  assert.deepEqual(raiseSummary(before.flop), {
    cap: "2",
    sizes: "3X / 2.5×，60％",
  });
  assert.deepEqual(
    raiseSummary(
      ["@0:60%", "@0:3x,jam-any"].map((raise) => ({ bet: "", raise })),
    ),
    { cap: "0", sizes: "— / jam-any" },
  );
  for (const repeated of ["60%,60％", "3X,3×"]) {
    assert.throws(() => gpu(draft(repeated)), /CUDA_UNSUPPORTED_RAISE/);
    assert.throws(() => compactFrame(draft(repeated)), /重复尺度/);
  }
});

test("a reraise uses the full street investment, resets at a deal and honors the current blind", () => {
  const source = {
    format: "riverline-study-current/1",
    streetMenus: {
      turn: "2/7500/5000/@2:6000/@1:30000x",
      river: "1/5000/5000/-/@1:30000x",
    },
  };
  const steps = [bet, raise];
  assert.equal(archiveRaiseMenu(source, 4, 0, [bet]), undefined);
  const ctx = nodeActionSizeContext(
    "native-general-postflop-paged/8",
    {
      actor: 0,
      potBb: 80,
      investedBb: [15, 45],
      raiseMenu: archiveRaiseMenu(source, 4, 0, steps),
    },
    200,
  );
  const reraise = actionPresentation("Raise(11100)", ctx);
  assert.equal(reraise.compactSize, "60%");
  assert.equal(reraise.name, "加注至 55.5 bb");
  assert.ok(reraise.label.includes("≈2.47×"));
  const river = nodeActionSizeContext("native-general-postflop-paged/8", {
    actor: 1,
    potBb: 165,
    investedBb: [100, 45],
    streetInvestedBb: [55, 0],
    raiseMenu: archiveRaiseMenu(source, 5, 1, [...steps, deal, bet]),
  });
  assert.equal(actionPresentation("Raise(16500)", river).compactSize, "3×");
});

test("merged, rounded, stack-capped and missing menus never invent a unique unit", () => {
  const read = (menu: string, bet: number, action: string) =>
    actionPresentation(action, facing(cpu("2/3300/5000/-/" + menu), bet));
  assert.equal(read("30000x,6000", 15, "Raise(4500)").compactSize, "3× / 60%");
  assert.equal(
    read("6000,6001", 6.6, "Raise(2652)").compactSize,
    "≈4.02× / 60%",
  );
  assert.equal(read("6001", 6.6, "Raise(2652)").compactSize, "60.01%");
  assert.match(read("25000x", 6.61, "Raise(1653)").label, /2.5×.*已取整/);
  assert.match(
    read("30000x", 6.6, "AllIn(1300)").label,
    /13 bb.*3×.*后手封顶.*1.97×.*19.3%/,
  );
  assert.equal(
    read("30000x,jam", 6.6, "AllIn(1300)").compactSize,
    "≈1.97× / ≈19.3%",
  );
  const resident = fields.parse(JSON.parse(gpu(draft("3x")).wire));
  assert.equal(
    actionPresentation("AllIn(1300)", facing(resident, 6.6)).compactSize,
    "≈1.97× / ≈19.3%",
  );
  for (const source of [
    undefined,
    cpu("2/3300/5000"),
    cpu("2/3300/5000/6000"),
    cpu("2/3300/5000/-/bad"),
  ])
    assert.equal(
      actionPresentation("Raise(4500)", facing(source, 15)).compactSize,
      "3× / 60%",
    );
  assert.equal(
    actionPresentation("Raise(4500)", facing(undefined, 0)).size,
    undefined,
  );
});

test("rail, rollup and combo details render the chosen unit or both equivalents in visible text", async () => {
  const hooks = registerHooks({
    load(url, context, next) {
      return url.endsWith(".css")
        ? { format: "module", source: "export default {}", shortCircuit: true }
        : next(url, context);
    },
  });
  try {
    const { SpotLine } = await import(
      "../../src/modules/analysis/SpotLine.tsx"
    );
    const { StrategyActions } = await import(
      "../../src/modules/analysis/StrategyActions.tsx"
    );
    const { HuComboSummary } = await import(
      "../../src/modules/analysis/HuComboSummary.tsx"
    );
    const { HuComboCards } = await import(
      "../../src/modules/analysis/HuComboCards.tsx"
    );
    const { StudyTreeEditor } = await import(
      "../../src/modules/analysis/StudyTreeEditor.tsx"
    );
    const { handComboDetails } = await import(
      "../../src/modules/analysis/workbench-data.ts"
    );
    const noop = () => {};
    const tree = renderToStaticMarkup(
      createElement(StudyTreeEditor, { draft: draft("60%"), update: noop }),
    );
    assert.match(tree, /本街累计投入|opponent’s total bet on this street/);
    assert.match(tree, /再加跟注后底池的 60%|60% of the pot after calling/);
    assert.match(tree, /aria-describedby="[^"]+"[^>]+value="60%"/);
    const actions = ["Fold", "Call", "Raise(2652)"];
    const row = {
      combo: "AcAd",
      hand: "AA",
      allocation: [0.2, 0.3, 0.5],
      actionEvBb: [0, 3, 4.5],
      equity: 0.6,
      evBb: 3.15,
      conditionalProbability: 1,
      availability: "available",
    };
    const board = ["2c", "3d", "7h"];
    for (const source of [cpu("2/3300/5000/-/6000"), undefined]) {
      const sizeContext = facing(source, 6.6);
      const [entry] = comboStrategyEntries(row, actions, sizeContext);
      assert.equal(entry.raiseSize, source ? "60%" : "≈4.02× / 60%");
      assert.equal(entry.frequency, 0.5);
      assert.equal(entry.evBb, 4.5);
      const common = { actions, sizeContext, preflop: false, onInspect: noop };
      const elements = [
        createElement(SpotLine, {
          horizontal: true,
          board,
          pot: 26.6,
          labels: [],
          path: [],
          identity: "test",
          live: { actor: 1, actions, context: sizeContext },
          move: noop,
          back: noop,
          redeal: noop,
          choose: noop,
          title: "",
          locked: false,
          children: null,
        }),
        createElement(StrategyActions, {
          actions,
          sizeContext,
          seatLabel: "IP",
          filtered: false,
          choices: actions.map((action, index) => ({
            action,
            index,
            frequency: row.allocation[index],
          })),
          onContinue: noop,
          onHighlight: noop,
        }),
        createElement(HuComboSummary, { ...common, rows: [row] }),
        createElement(HuComboCards, {
          ...common,
          strategyOnly: false,
          items: handComboDetails("AA", [row], board),
        }),
      ];
      for (const element of elements) {
        const visible = renderToStaticMarkup(element).replace(/<[^>]+>/g, " ");
        assert.match(visible, /26\.52 bb/);
        assert.match(visible, /60%/);
        assert.equal(visible.includes("≈4.02×"), !source);
      }
    }
  } finally {
    hooks.deregister();
  }
});
