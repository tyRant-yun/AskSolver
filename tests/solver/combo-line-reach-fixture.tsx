/** Public synthetic display case. Deliberately unequal compatible root masses. */
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ComboSlotMatrix } from "../../src/modules/analysis/ComboSlotMatrix";
import { postflopLineReachFromInputs } from "../../src/modules/analysis/postflop-line-reach";
import { classifyEffectiveReach } from "../../src/modules/analysis/effective-reach";
import { handClasses } from "../../src/modules/study/domain";
import type { ResultRow } from "../../src/modules/analysis/ResultViews";
import {
  setProbabilityUnit,
  useProbabilityUnit,
} from "../../src/modules/analysis/probability-display";
import "../../src/modules/analysis/HuResearchWorkbench.css";
import "../../src/styles/global.css";

const weights: Record<string, number> = {
  AA: 0.9388,
  AKs: 0.9234,
  ATo: 0.8822,
  KK: 0,
  QQ: 0,
  "88": 1e-10,
  "77": 0.0003249,
};
const inputs = handClasses.flatMap(({ label, combos }) =>
  Object.hasOwn(weights, label)
    ? combos.map((combo, i) => {
        const denominator =
          label === "KK" ? 0 : label === "ATo" && i === 0 ? 11 : 1;
        const p = label === "ATo" && i === 0 ? 0.9434 : weights[label];
        return { combo, hand: label, numerator: p * denominator, denominator };
      })
    : [],
);
const reach = postflopLineReachFromInputs(inputs);
const nodeMass = inputs.reduce((total, row) => total + row.numerator, 0);
const rows: ResultRow[] = inputs.map(({ combo, hand, numerator }) => ({
  combo,
  hand,
  ownReachWeight: 1,
  compatibleMass: numerator,
  allocation: [1],
  equity: null,
  evBb: null,
  actionEvBb: null,
  availability: numerator > 0 ? "available" : "unreachable",
  conditionalProbability: numerator / nodeMass,
}));
const effective = classifyEffectiveReach(rows);
function Case() {
  const [filter, toggle] = useState(false);
  const [pick, select] = useState("");
  const unit = useProbabilityUnit();
  return (
    <div className="hu-research-workbench">
      <button id="filter" onClick={() => toggle(!filter)}>
        Filter
      </button>
      <button
        id="unit"
        onClick={() => setProbabilityUnit(unit === "%" ? "‰" : "%")}
      >
        {unit}
      </button>
      <div className="hu-main-matrix" style={{ width: "100%", height: "82vh" }}>
        <ComboSlotMatrix
          metric="line-reach"
          rows={rows}
          actions={["check"]}
          ready
          selected={pick}
          onSelect={(hand) => select(hand)}
          reachPresentation={effective}
          board={["2s", "3h", "4c"]}
          lineReach={reach}
          visibleRows={
            filter
              ? rows.filter(
                  (r) =>
                    r.hand !== "AA" &&
                    r.combo !== inputs.find((i) => i.hand === "ATo")?.combo,
                )
              : rows
          }
        />
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Case />);
