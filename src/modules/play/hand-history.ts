import { practiceUi } from "../../i18n/practice-messages";
import type { HandSummary, HandView } from "./domain";

export type RecordQuery = {
  position: string;
  street: string;
  markedOnly: boolean;
  number: string;
  order: "recent" | "gain" | "loss";
};

export const emptyQuery: RecordQuery = {
  position: "",
  street: "",
  markedOnly: false,
  number: "",
  order: "recent",
};

export function visibleHands(
  rows: HandSummary[],
  { number, order }: RecordQuery,
) {
  const matches = rows.filter((h) => String(h.number).includes(number.trim()));
  if (order === "recent") return matches;
  return matches.sort((a, b) => {
    if (a.net === null) return b.net === null ? 0 : 1;
    if (b.net === null) return -1;
    return order === "gain" ? b.net - a.net : a.net - b.net;
  });
}

// The service tests street and markedOnly independently at hand level.
// Prefer a matching marked decision, then the hero's first action on that street.
export function replayStart(
  hand: Pick<HandView, "events" | "hero" | "marks">,
  query: RecordQuery,
) {
  const { street, markedOnly } = query;
  const matches = hand.events
    .map((event, i) => ({ event, i }))
    .filter(
      ({ event }) =>
        event.actor === hand.hero &&
        (!street || event.street === Number(street)),
    );
  if (markedOnly) {
    const mark = matches.find(({ i }) => hand.marks.includes(i));
    if (mark) return mark.i;
  }
  return street ? (matches[0]?.i ?? 0) : 0;
}

export function handResult(row: HandSummary) {
  if (row.stopped) return practiceUi("已停止");
  if (!row.complete)
    return row.paused ? practiceUi("已暂停") : practiceUi("进行中");
  if (row.net === null) return practiceUi("已结束");
  return (row.net > 0 ? "+" : "") + (row.net / 100).toFixed(2) + " bb";
}

const date = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export function handTime(created: string) {
  const value = Date.parse(created);
  return Number.isFinite(value) ? date.format(value) : "—";
}
