import {
  makePreflopContext,
  preflopSeatRoles,
  scenarioLabel,
  tableSeats,
  type PreflopTableContext,
  type TableSeat,
} from "./preflop-table-context";

import { WorkbenchGuide } from "./WorkbenchGuide";

export function PreflopTableSetup({
  context,
  onChange,
}: {
  context?: PreflopTableContext;
  onChange: (context: PreflopTableContext) => void;
}) {
  const draft = context ?? makePreflopContext("hu");
  const { oop, ip, aggressor } = preflopSeatRoles(draft);
  const seats: readonly TableSeat[] = tableSeats[draft.table];
  function changeSeat(index: 0 | 1, value: string) {
    const seat = seats.find((candidate) => candidate === value);
    if (!seat || seat === draft.seats[1 - index]) return;
    const next: [TableSeat, TableSeat] = [...draft.seats];
    next[index] = seat;
    onChange({ ...draft, seats: next });
  }
  return (
    <details className="study-preflop-table">
      <summary>
        翻前座位{context && ` · ${context.table === "hu" ? "HU" : "6-max"}`}
      </summary>
      <div className="study-preflop-fields">
        <label>
          翻前桌型
          <select
            value={draft.table}
            onChange={(e) => {
              const table = e.target.value;
              if (table === "hu" || table === "6max")
                onChange(makePreflopContext(table));
            }}
          >
            <option value="hu">HU</option>
            <option value="6max">6-max</option>
          </select>
        </label>
        <label>
          行动线
          <select
            value={draft.line}
            onChange={(e) => {
              const line = e.target.value;
              if (
                line === "manual" ||
                line === "open-call" ||
                line === "open-3bet-call" ||
                line === "open-3bet-4bet-call"
              )
                onChange({ ...draft, line });
            }}
          >
            <option value="manual">自定义</option>
            <option value="open-call">单次加注</option>
            <option value="open-3bet-call">3-bet</option>
            <option value="open-3bet-4bet-call">4-bet</option>
          </select>
        </label>
        {draft.table === "6max" &&
          ([0, 1] as const).map((index) => (
            <label key={index}>
              在局座位 {index + 1}
              <select
                value={draft.seats[index]}
                onChange={(e) => changeSeat(index, e.target.value)}
              >
                {seats.map((seat) => (
                  <option
                    key={seat}
                    value={seat}
                    disabled={seat === draft.seats[1 - index]}
                  >
                    {seat}
                  </option>
                ))}
              </select>
            </label>
          ))}
      </div>
      <p>
        {oop} OOP · {ip} IP{aggressor && ` · ${aggressor} 翻前主动`}
      </p>
      {draft.line !== "manual" && <p>{scenarioLabel(draft)}</p>}
      <div className="study-preflop-help">
        <span>仅两人翻后</span>
        <WorkbenchGuide topic="positions" label="座位说明" />
      </div>
    </details>
  );
}
