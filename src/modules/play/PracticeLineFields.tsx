import type { ReactNode } from "react";
import { tableSeats, type TableSeat } from "../analysis/preflop-table-context";
import {
  parseRangeSnapshot,
  type RangeSnapshot,
} from "../analysis/studio-snapshot";
import { defaultLine, type PracticeLine } from "./practice-draft";
import s from "./PracticeSpot.module.css";

const paths = [
  ["limp", "补齐 · 过牌", "Limp · Check"],
  ["iso", "补齐 · 隔离 · 跟注", "Limp · Raise · Call"],
  ["srp", "单加注 · 跟注", "Open · Call"],
  ["3bp", "3-Bet · 跟注", "3-Bet · Call"],
  ["4bp", "4-Bet · 跟注", "4-Bet · Call"],
] as const;

export function lineIssue(error: string, en: boolean) {
  switch (error) {
    case "range-scenario-seats":
      return en
        ? "Select the two seats in preflop order."
        : "按翻前行动顺序选择两个不同位置";
    case "range-scenario-stack":
      return en
        ? "Enter a starting stack greater than 1 bb."
        : "起始筹码需大于 1 bb";
    case "range-scenario-min-raise":
      return en
        ? "Raise to at least the current price plus the last full raise."
        : "加注到的总额至少为当前价加上次完整加注的增量";
    case "range-scenario-all-in":
      return en
        ? "Leave chips for the flop."
        : "加注到的总额须小于起始筹码，翻牌需有后手";
    case "range-scenario-limp":
      return en
        ? "A limped pot must include the BB."
        : "补齐过牌局面须有大盲位";
    case "按翻前行动建局需指定三张翻牌或选择随机翻牌。转河局面请手填本街底池和范围。":
      return en
        ? "Use three cards or a random flop. Enter a turn or river spot manually."
        : error;
    default:
      return en
        ? "Check the board, amounts and both ranges or load a two-seat snapshot."
        : error;
  }
}
function history(spot: RangeSnapshot, en: boolean) {
  return spot.history
    .map((a) => {
      const action = en
        ? { fold: "fold", raise: "to", call: "call to", check: "check" }
        : { fold: "弃牌", raise: "加到", call: "跟至", check: "过牌" };
      return (
        a.seat +
        " " +
        action[a.action] +
        (a.action === "raise" || a.action === "call" ? " " + a.toCbb / 100 : "")
      );
    })
    .join(" → ");
}

export function PreflopFacts({
  snapshot,
  en,
}: {
  snapshot: string;
  en: boolean;
}) {
  const spot = parseRangeSnapshot(snapshot);
  return (
    <p>
      {spot.table.toUpperCase()} · OOP {spot.seats.oop} · IP {spot.seats.ip}
      {spot.history.length > 0 && (
        <>
          <br />
          {en ? "Preflop (bb)" : "翻前（bb）"}　{history(spot, en)}
        </>
      )}
    </p>
  );
}

export function PracticeLineFields({
  en,
  value,
  onChange,
  spot,
  children,
}: {
  en: boolean;
  value?: PracticeLine;
  onChange: (next?: PracticeLine) => void;
  spot?: RangeSnapshot;
  children: ReactNode;
}) {
  const t = (zh: string, english: string) => (en ? english : zh);
  const patch = (p: Partial<PracticeLine>) => onChange({ ...value!, ...p });
  const seats: readonly TableSeat[] = tableSeats[value?.table ?? "hu"];
  function amount(field: "open" | "three" | "four" | "depth", label: string) {
    return (
      <label>
        {label} bb
        <input
          inputMode="decimal"
          value={value![field]}
          maxLength={10}
          onChange={(e) => patch({ [field]: e.target.value })}
        />
      </label>
    );
  }
  return (
    <section className={s.line}>
      <div className={s.seats}>
        <label>
          {t("翻前行动", "Preflop")}
          <select
            value={value?.line ?? "manual"}
            onChange={(e) => {
              const line = e.target.value;
              if (line === "manual") onChange();
              else
                onChange({
                  ...(value ?? defaultLine),
                  line: line as PracticeLine["line"],
                  ...(line === "limp" ? { second: "BB" } : {}),
                });
            }}
          >
            <option value="manual">{t("手填当前局面", "Manual spot")}</option>
            {paths.map(([key, zh, english]) => (
              <option value={key} key={key}>
                {t(zh, english)}
              </option>
            ))}
          </select>
        </label>
        {value ? (
          <>
            <label>
              {t("桌型", "Table")}
              <select
                value={value.table}
                onChange={(e) => {
                  const table = e.target.value as PracticeLine["table"];
                  patch({
                    table,
                    first: table === "hu" ? "BTN/SB" : "BTN",
                    second: "BB",
                  });
                }}
              >
                <option value="hu">HU</option>
                <option value="6max">6-max</option>
                <option value="9max">9-max</option>
              </select>
            </label>
            <label>
              {t("先入池", "First in")}
              <select
                value={value.first}
                disabled={value.table === "hu"}
                onChange={(e) => patch({ first: e.target.value as TableSeat })}
              >
                {seats.slice(0, -1).map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              {t("后入池", "Second in")}
              <select
                value={value.second}
                disabled={value.table === "hu" || value.line === "limp"}
                onChange={(e) => patch({ second: e.target.value as TableSeat })}
              >
                {seats.slice(1).map((x) => (
                  <option
                    disabled={seats.indexOf(x) <= seats.indexOf(value.first)}
                    key={x}
                  >
                    {x}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : (
          children
        )}
      </div>
      {value && (
        <>
          <div className={s.seats}>
            {amount("depth", t("翻前筹码", "Starting stack"))}
            {value.line !== "limp" &&
              amount(
                "open",
                value.line === "iso"
                  ? t("隔离到", "Isolate to")
                  : t("开到", "Open to"),
              )}
            {["3bp", "4bp"].includes(value.line) &&
              amount("three", t("3-Bet 到", "3-Bet to"))}
            {value.line === "4bp" && amount("four", t("4-Bet 到", "4-Bet to"))}
          </div>
          {spot && (
            <output>
              <b>
                {t("翻牌底池", "Flop pot")} {spot.potCbb / 100} bb ·{" "}
                {t("后手", "Stack")} {spot.stackCbb / 100} bb
              </b>
              <span>{history(spot, en)}</span>
            </output>
          )}
          <small>
            {t(
              "无前注或抽水。分别填入翻前行动结束后两席的范围，其他位置弃牌。",
              "Enter both ranges after preflop. All other seats fold. No ante or rake.",
            )}
          </small>
        </>
      )}
    </section>
  );
}
