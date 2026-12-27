import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ComboSlotMatrix } from "../../src/modules/analysis/ComboSlotMatrix";
import type { ResultRow } from "../../src/modules/analysis/ResultViews";
import {
  emptyNodeFilters,
  filterNodeRows,
  type NodeFilters,
} from "../../src/modules/analysis/hand-classification";
import {
  postflopActionLineReachDetail,
  postflopLineReachFromInputs,
} from "../../src/modules/analysis/postflop-line-reach";
import {
  formatEquityRealization,
  formatProbability,
  formatStrategyProbability,
  getProbabilityUnit,
  setProbabilityUnit,
} from "../../src/modules/analysis/probability-display";

const board = ["2c", "3d", "4c"];

it("distinguishes a fully blocked hand from tiny positive joint reach before and after the turn", () => {
  const tiny = 1e-19;
  const us = [
    { combo: "AsKs", ownReachWeight: 1, compatibleMass: tiny },
    { combo: "QcQd", ownReachWeight: 1, compatibleMass: 0.3 + tiny },
  ];
  const them = [
    { combo: "As9c", ownReachWeight: 0.1, compatibleMass: 0.1 },
    { combo: "Ks8d", ownReachWeight: 0.2, compatibleMass: 0.2 },
    { combo: "JsJh", ownReachWeight: tiny, compatibleMass: 2 * tiny },
  ];
  const read = (runout: string[], joint: number) =>
    postflopActionLineReachDetail(
      [us, them], board, [{ ...us[0], compatibleMass: joint }, us[1]], runout, 0,
    );
  const turn = read([...board, "Js"], 0);
  expect(turn.combos.AsKs).toEqual({
    status: "no-denominator", denominator: 0, probability: null,
  });
  expect(turn.classes.AKs).toBeUndefined();
  const flop = read(board, tiny / 4);
  expect(flop.combos.AsKs).toMatchObject({
    status: "available", denominator: tiny, probability: 0.25,
  });
  expect(flop.classes.AKs).toBe(0.25);
  expect(read(board, 0).combos.AsKs.probability).toBe(0);
});

it("masks all filtered slots, including zero and unreachable, without reweighting visible classes", () => {
  const row = (combo: string, ownReachWeight: number, compatibleMass: number): ResultRow => ({
    combo, hand: "A8s", ownReachWeight, compatibleMass,
    conditionalProbability: compatibleMass, allocation: compatibleMass ? [1] : null,
    availability: compatibleMass ? "available" : "unreachable",
    equity: null, evBb: null, actionEvBb: null,
  });
  const rows = [row("As8s", 1, 1), row("Ah8h", 0, 0), row("Ac8c", 1, 0)];
  const lineReach = postflopLineReachFromInputs([
    { combo: "As8s", numerator: 1, denominator: 1 },
    { combo: "Ah8h", numerator: 0, denominator: 1 },
    { combo: "Ac8c", numerator: 0, denominator: 0 },
  ]);
  const render = (suits: NodeFilters["suits"]) => {
    const actions = ["check"];
    const visibleRows = filterNodeRows(rows, board, actions, { ...emptyNodeFilters, suits });
    const html = renderToStaticMarkup(createElement(ComboSlotMatrix, {
      rows, visibleRows, board, actions, ready: true, selected: "A8s",
      onSelect: () => {}, metric: "line-reach", lineReach,
    }));
    return html.split('data-hand="A8s"')[1].split("</button>")[0];
  };
  const hidden = render(["d"]);
  expect(hidden).not.toContain("data-class-line-reach");
  expect(hidden).not.toContain("data-class-line-status");
  expect(hidden.match(/data-slot-status="filtered"/g)).toHaveLength(3);
  expect(hidden).not.toContain("data-line-reach=");
  expect(hidden).not.toContain("%");
  const partial = render(["h"]);
  expect(partial).toContain('data-class-line-reach="0.5"');
  expect(partial).toContain('data-combo-slot="Ah8h" data-slot-status="zero"');
  expect(partial).not.toContain('data-line-reach="1"');
  const all = render([]);
  expect(all).toContain('data-class-line-reach="0.5"');
  expect(all).toContain('data-combo-slot="Ac8c" data-slot-status="no-denominator"');
  expect(all).toContain('data-line-reach="1"');
});

it("shows signed EQR as a percentage while preserving probability and missing-value rules", () => {
  const original = getProbabilityUnit();
  try {
    setProbabilityUnit("‰");
    const equity = 0.15 / 1.567284375;
    const eqr = (15 * equity - 2.5) / (10 * equity);
    for (const locale of ["zh-CN", "en"] as const) {
      expect(formatEquityRealization(eqr, { digits: 2, locale })).toBe("-111.21%");
      expect(formatEquityRealization(1.25, { digits: 1, locale })).toBe("125.0%");
      expect(formatEquityRealization(-0, { locale })).toBe("0%");
      expect(formatEquityRealization(-1e-9, { locale })).toMatch(/^-[1-9].*%$/);
      for (const value of [null, undefined, NaN, Infinity, -Infinity])
        expect(formatEquityRealization(value, { locale })).toBe("—");
      expect(formatProbability(-0.25, { locale, allowAboveOne: true })).toBe("—");
      expect(formatStrategyProbability(1.25, { locale })).toBe("—");
      expect(formatProbability(0.25, { locale })).toBe("250‰");
    }
  } finally {
    setProbabilityUnit(original);
  }
});
