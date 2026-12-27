import {projectConditionalFrequency,conditionalFrequencyLabel,useRawConditionalFrequencies,setRawConditionalFrequencies} from "./conditional-frequency-display";
import { formatStrategyProbability } from "./probability-display";
import { formatProbability } from "./probability-display";
import { useProductLocale } from "../../i18n/product-locale";
import { studyTerm, studyText } from "../../i18n/study-copy";
import { StudyHelp } from "./StudyHelp";
import { Card } from "../../shared/ui";
import { comboSuitSymbols } from "./combo-slot-matrix";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { actionPaint as actionColor } from "./action-colors";
import type { RealSolution, RealTool } from "./real-domain";
import type { TurnPath } from "../../../contracts/solver/turn";
import { HuReportPlot } from "./HuReportPlot";
import { readRangeComparison } from "./range-comparison-client";
import {
  chanceReportMean,
  displayChanceReportRow,
  reportRow,
  type ChanceReportRow,
  type ChanceReportView,
} from "./chance-report";

type ChanceNode = {
  solution: { contentHash: string };
  node: {
    kind: string;
    path: TurnPath;
    board: string[];
    chanceCards?: { card: string; probability: number | null }[];
  };
};
const number = (v: number | null, pct = false) =>
  v === null ? studyText("unknown") : pct ? formatStrategyProbability(v,{digits:2}) : v.toFixed(4);
export function ChanceReport({
  solution,
  bigBlind = 100,
  view,
  onView,
  onNavigate,
  call,
  fixed,
  initialMode = "table",
  showOrigin = true,
}: (
  | {
      fixed: { identity: string; rows: ChanceReportRow[]; controls?: ReactNode;
        coverage?: (row:ChanceReportRow)=>ReactNode };
      solution?: never;
      call?: never;
    }
  | {
      solution: RealSolution;
      fixed?: never;
      call: <T>(tool: RealTool, input?: Record<string, unknown>) => Promise<T>;
    }
) & {
  bigBlind?: number;
  initialMode?: "table" | "chart";
  showOrigin?: boolean;
  view: ChanceReportView;
  onView: (v: ChanceReportView | undefined) => void;
  onNavigate: (path: TurnPath, labels: string[]) => void;
}) {
  const { locale } = useProductLocale();
  const rawConditional=useRawConditionalFrequencies();
  const [loadedRows, setRows] = useState<ChanceReportRow[]>([]);
  const rows = fixed?.rows ?? loadedRows;
  const [domain, setDomain] = useState(0);
  const [publicDomain, setPublicDomain] = useState(0);
  const [progress, setProgress] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState(initialMode);
  const [rank, setRank] = useState("");
  const [suit, setSuit] = useState("");
  const ticket = useRef(0);
  const cache = useRef(
    new Map<
      string,
      { rows: ChanceReportRow[]; domain: number; publicDomain: number }
    >(),
  );
  const identity = JSON.stringify([
    fixed?.identity ?? solution?.ref.contentHash,
    view.path,
  ]);
  useEffect(() => {
    ++ticket.current;
    setBusy(false);
    setProgress("");
    setRank("");
    setSuit("");
    setMode(initialMode);
    if (fixed) {
      setDomain(fixed.rows.length);
      setPublicDomain(fixed.rows.length);
      setProgress(studyText("read01", fixed.rows.length, fixed.rows.length));
      return;
    }
    const saved = cache.current.get(identity);
    setRows(saved?.rows ?? []);
    setDomain(saved?.domain ?? 0);
    setPublicDomain(saved?.publicDomain ?? 0);
    if (saved) setProgress(studyText("read01", saved.rows.length, saved.domain));
    return () => {
      ++ticket.current;
    };
  }, [identity]);
  async function run() {
    if (fixed) return;
    const id = ++ticket.current;
    setBusy(true);
    setRows([]);
    setDomain(0);
    setPublicDomain(0);
    setProgress(studyText("readingTheChanceNode"));
    const output: ChanceReportRow[] = [];
    try {
      const root = await call<ChanceNode>("real_turn_solution_query", {
        solutionId: solution.ref.id,
        path: view.path,
        player: 0,
        limit: 1,
      });
      if (ticket.current !== id) return;
      if (
        root.solution.contentHash !== solution.ref.contentHash ||
        JSON.stringify(root.node.path) !== JSON.stringify(view.path) ||
        root.node.kind !== "chance" ||
        !root.node.chanceCards
      )
        throw Error(studyText("theReportOriginIsNotAChanceNode"));
      const cards = root.node.chanceCards;
      setDomain(cards.length);
      setPublicDomain(52 - root.node.board.length);
      for (const item of cards) {
        if (ticket.current !== id) return;
        setProgress(
          studyText("reading0123", output.length + 1, cards.length, item.card[0], comboSuitSymbols[item.card[1]]),
        );
        let row: ChanceReportRow;
        try {
          const path: TurnPath = [
            ...view.path,
            { kind: "deal", card: item.card },
          ];
          const result = await readRangeComparison({
            solutionId: solution.ref.id,
            fixedSolution: solution,
            path: [],
            turnPath: path,
            cancelled: () => ticket.current !== id,
          });
          row = reportRow(
            item.card,
            item.probability,
            result.series,
            result.actions,
            result.actor,
          );
          row.sizeContext = result.sizeContext;
        } catch (e) {
          row = {
            card: item.card,
            probability: item.probability,
            status: studyText("notCoveredOrReadFailed0", String(e)),
            ev0: null,
            ev1: null,
            eq0: null,
            eq1: null,
            actions: [],
          };
        }
        if (ticket.current !== id) return;
        output.push(row);
        setRows([...output]);
      }
      if (cache.current.size >= 8)
        cache.current.delete(cache.current.keys().next().value!);
      cache.current.set(identity, {
        rows: output,
        domain: cards.length,
        publicDomain: 52 - root.node.board.length,
      });
      setProgress(studyText("read01", output.length, cards.length));
    } catch (e) {
      if (ticket.current === id) setProgress(String(e));
    } finally {
      if (ticket.current === id) setBusy(false);
    }
  }
  // Cache native values. Changing BB re-renders these values without stale scaled entries.
  const displayRows = rows.map((row) =>
    displayChanceReportRow(row, solution?.queryModel, bigBlind, locale),
  );
  const chartActions = [
    ...new Map(
      displayRows.flatMap((row) =>
        row.actions.map(
          ({ action, label }) => [action, { action, label }] as const,
        ),
      ),
    ).values(),
  ];
  const actionDomain = chartActions.map(({ action }) => action);
  const sorted = [...displayRows].sort((a, b) => {
    const x = a[view.sort],
      y = b[view.sort];
    if (x === null) return y === null ? 0 : 1;
    if (y === null) return -1;
    const value =
      typeof x === "string" && typeof y === "string"
        ? x.localeCompare(y)
        : Number(x) - Number(y);
    return view.descending ? -value : value;
  });
  const visible = sorted.filter(
    (row) =>
      (!rank || row.card[0].toUpperCase() === rank) &&
      (!suit || row.card[1].toLowerCase() === suit),
  );
  const openCard = (card: string) =>
    onNavigate([...view.path, { kind: "deal", card }], [...view.labels, card]);
  return (
    <section className="hu-chance-report" aria-label={studyText("sameSolutionRunoutReport")}>
      <div className="report-heading">
        <h3>{studyText("runoutReport")}</h3>
        {rows.some(row=>projectConditionalFrequency(row.actions.map(a=>a.frequency),row.actions.length).projected)&&<button type="button" aria-pressed={rawConditional} onClick={()=>setRawConditionalFrequencies(!rawConditional)}>{locale==="en"?(rawConditional?"Mute tiny":"Show raw"):(rawConditional?"淡化近零":"显示近零原值")}</button>}
        <StudyHelp label={studyText("howToReadTheRunoutReport")}>
          <p>{studyText("compareTheNextBoardCardsInThisSolution")}</p>
          <p>{studyText("meansAreWeightedByDealProbabilityFiltersAffect")}</p>
          <p>{studyText("hatchingIndicatesMissingOrInapplicableDataAvailableActions")}</p>
          {!!publicDomain && (
            <p>{studyText("cardsRemainingAfterTheBoard")}{publicDomain}{studyText("availableInThisTree")}{domain}{studyText("value")}</p>
          )}
        </StudyHelp>
        <span role="status">{fixed ? studyText("read01",fixed.rows.length,fixed.rows.length) : progress}</span>
        {!fixed && (
          <button
            aria-label={rows.length ? studyText("refreshRunoutReport") : studyText("queryFullRunoutReport")}
            disabled={busy}
            onClick={() => void run()}
          >
            {rows.length ? studyText("refresh") : studyText("queryAll")}
          </button>
        )}
        {busy && (
          <button
            onClick={() => {
              ++ticket.current;
              setBusy(false);
              setProgress(studyText("cancelledPartialResultsHaveNoAllCardMean"));
            }}
          >{studyText("cancelQuery")}</button>
        )}
        {showOrigin && (
          <button onClick={() => onNavigate(view.path, view.labels)}>{studyText("backToTheReportOrigin")}</button>
        )}
        <button aria-label={studyText("closeRunoutReport")} onClick={() => onView(undefined)}>{studyText("close")}</button>
      </div>
      {fixed?.controls}
      {rows.length > 0 && (
        <div className="report-means">
          <b>{studyText("allCardMean")}</b>
          {(["ev0", "ev1", "eq0", "eq1"] as const).map((metric, index) => {
            const avg = chanceReportMean(displayRows, domain, metric);
            return (
              <span key={metric}>
                {["OOP EV", "IP EV", "OOP EQ", "IP EQ"][index]}{" "}
                <strong>
                  {avg === null
                    ? "—"
                    : number(avg, index >= 2) + (index < 2 ? " bb" : "")}
                </strong>
              </span>
            );
          })}
          {rows.some((r) => r.status !== "已查询") && (
            <small>{studyText("missingCards")}{rows.filter((r) => r.status !== "已查询").length}{studyText("cards")}</small>
          )}
        </div>
      )}
      <div className="hu-report-options">
        {(["table", "chart"] as const).map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={mode === item}
            onClick={() => setMode(item)}
          >
            {item === "table" ? studyText("table") : studyText("chart")}
          </button>
        ))}
        <label>{studyText("sortBy")}<select
            aria-label={studyText("reportSort")}
            value={view.sort}
            onChange={(e) => {
              const sort = (
                ["card", "probability", "ev0", "ev1", "eq0", "eq1"] as const
              ).find((v) => v === e.target.value);
              if (sort) onView({ ...view, sort });
            }}
          >
            {[
              ["card", studyText("card")],
              ["probability", studyText("conditionalDealProbability")],
              ["ev0", "OOP EV"],
              ["ev1", "IP EV"],
              ["eq0", "OOP EQ"],
              ["eq1", "IP EQ"],
            ].map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button
          onClick={() => onView({ ...view, descending: !view.descending })}
        >
          {view.descending ? studyText("descending") : studyText("ascending")}
        </button>
        <label>{studyText("rank")}{" "}
          <select
            aria-label={studyText("filterByRank")}
            value={rank}
            onChange={(e) => setRank(e.target.value)}
          >
            <option value="">{studyText("all")}</option>
            {[..."AKQJT98765432"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>{studyText("suit")}{" "}
          <select
            aria-label={studyText("filterBySuit")}
            value={suit}
            onChange={(e) => setSuit(e.target.value)}
          >
            <option value="">{studyText("all")}</option>
            {[
              ["s", "♠"],
              ["h", "♥"],
              ["d", "♦"],
              ["c", "♣"],
            ].map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {(rank || suit) && (
          <small>{studyText("filter")}{visible.length} / {rows.length}
          </small>
        )}
      </div>
      {rows.length > 0 && !visible.length && <p>{studyText("noLoadedRunoutsMatchTheseFilters")}</p>}
      {mode === "chart" ? (
        <HuReportPlot rows={visible} actions={chartActions} onOpen={openCard} />
      ) : (
        <div className="report-table">
          <table>
            <thead>
              <tr>
                <th>{studyText("card")}</th>
                <th>{studyText("conditionalProbability")}</th>
                <th>OOP EV bb</th>
                <th>IP EV bb</th>
                <th>OOP EQ</th>
                <th>IP EQ</th>
                <th>{studyText("actingPlayerSStrategy")}</th>
                <th>{studyText("coverage")}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.card}>
                  <td>
                    <button
                      type="button"
                      className="hu-report-deal"
                      aria-label={row.card}
                      disabled={row.status !== "已查询"}
                      onClick={() => openCard(row.card)}
                    >
                      <Card card={row.card} small />
                    </button>
                  </td>
                  <td>{formatProbability(row.probability,{digits:2})}</td>
                  <td>{number(row.ev0)}</td>
                  <td>{number(row.ev1)}</td>
                  <td>{number(row.eq0, true)}</td>
                  <td>{number(row.eq1, true)}</td>
                  <td>
                    {row.actions.length
                      ? row.actions.map((v,i) => (
                          <span className="study-action-chip" key={v.action}>
                            <i
                              style={{
                                background: actionColor(v.action, actionDomain),
                              }}
                            />
                            {v.label} {conditionalFrequencyLabel(projectConditionalFrequency(row.actions.map(a=>a.frequency),row.actions.length,rawConditional),i,2)}
                          </span>
                        ))
                      : studyText("noActionOrUnknown")}
                  </td>
                  <td>{fixed?.coverage?.(row)??studyTerm(row.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
