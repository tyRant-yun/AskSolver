import { useState } from "react";
import { archiveNumber, frequency, lockAction } from "./archive-display";
import type { Presentation } from "./presentation";

function delta(value: number, unit: string) {
  return (value > 0 ? "+" : "") + archiveNumber(value, unit);
}

export function PresentationComparison({
  comparison,
}: {
  comparison: NonNullable<Presentation["comparison"]>;
}) {
  const [open, toggle] = useState(true);
  const { actions, before, after, seat, beforeEv, afterEv } = comparison;
  return (
    <section className="rl-present-comparison" aria-label="原档与派生档对照">
      <button type="button" aria-expanded={open} onClick={() => toggle(!open)}>
        原档对照 <span aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div>
          <span>
            <b>{seat === 0 ? "OOP" : "IP"} · 根节点</b>
            原档 → 派生档
          </span>
          <span>
            <b>范围 EV <em>{delta(afterEv - beforeEv, " bb")}</em></b>
            {archiveNumber(beforeEv)} → {archiveNumber(afterEv, " bb")}
          </span>
          {actions.map((action, i) => (
            <span key={action}>
              <b>
                {lockAction(action)}
                <em>{delta((after[i] - before[i]) * 100, " pp")}</em>
              </b>
              {frequency(before[i])} → {frequency(after[i])}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
