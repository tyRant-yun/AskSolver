import { setupLabel, isSetupEnglish } from "../../i18n/study-setup";
import {
  makePreflopContext,
  preflopSeatRoles,
  readPreflopTableContext,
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
  const positions = draft.seats.map(s=>seats.indexOf(s));
  const squeeze = Math.abs(positions[0]-positions[1])>1;
  const allowSeat=(index:0|1,seat:TableSeat)=>{
    const next:[TableSeat,TableSeat]=[...draft.seats];
    next[index]=seat;
    return !!readPreflopTableContext(JSON.stringify({...draft,seats:next}));
  };
  function changeSeat(index: 0 | 1, value: string) {
    const seat = seats.find((candidate) => candidate === value);
    if (!seat || !allowSeat(index,seat)) return;
    const next: [TableSeat, TableSeat] = [...draft.seats];
    next[index] = seat;
    onChange({ ...draft, seats: next });
  }
  return (
    <details className="study-preflop-table">
      <summary>{setupLabel("翻前座位")}{context && ` · ${context.table === "hu" ? "HU" : context.table === "9max" ? "9-max" : "6-max"}`}
      </summary>
      <div className="study-preflop-fields">
        <label>{setupLabel("翻前桌型")}<select
            value={draft.table}
            onChange={(e) => {
              const table = e.target.value;
              if (table === "hu" || table === "6max" || table === "9max")
                onChange(makePreflopContext(table));
            }}
          >
            <option value="hu">HU</option>
            <option value="6max">6-max</option>
            <option value="9max">9-max</option>
          </select>
        </label>
        <label>{setupLabel("行动线")}<select
            value={draft.line}
            onChange={(e) => {
              const next=readPreflopTableContext(JSON.stringify({...draft,line:e.target.value}));
              if(next)onChange(next);
            }}
          >
            <option value="manual">{setupLabel("自定义")}</option>
            <option value="open-call">{setupLabel("单次加注")}</option>
            <option value="open-3bet-call">3-bet</option>
            <option value="open-3bet-4bet-call">4-bet</option>
            <option value="open-3bet-4bet-5bet-call">5-bet</option>
            <option value="limp-check" disabled={!draft.seats.includes("BB")}>{isSetupEnglish()?"Limp / check":"平跟过牌"}</option>
            <option value="limp-raise-call">{isSetupEnglish()?"Limp / isolate / call":"隔离跟注"}</option>
            <option value="limp-raise-reraise-call">{isSetupEnglish()?"Limp / reraise":"平跟再加注"}</option>
            <option value="squeeze-call" disabled={!squeeze}>{isSetupEnglish()?"Squeeze / call":"挤压跟注"}</option>
          </select>
        </label>
        {draft.table !== "hu" &&
          ([0, 1] as const).map((index) => (
            <label key={index}>{setupLabel("在局座位 ")}{index + 1}
              <select
                value={draft.seats[index]}
                onChange={(e) => changeSeat(index, e.target.value)}
              >
                {seats.map((seat) => (
                  <option
                    key={seat}
                    value={seat}
                    disabled={!allowSeat(index,seat)}
                  >
                    {seat}
                  </option>
                ))}
              </select>
            </label>
          ))}
      </div>
      <p>
        {oop} OOP · {ip} IP{aggressor && (isSetupEnglish() ? ` · Preflop aggressor: ${aggressor}` : ` · ${aggressor} 翻前主动`)}
      </p>
      {draft.line !== "manual" && <p>{scenarioLabel(draft, isSetupEnglish() ? "en" : "zh-CN")}</p>}
      <div className="study-preflop-help">
        <span>{setupLabel("仅两人翻后")}</span>
        <WorkbenchGuide topic="positions" label={setupLabel("座位说明")} />
      </div>
    </details>
  );
}
