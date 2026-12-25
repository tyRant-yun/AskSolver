import { formatProbability } from "./probability-display";
import { getProductLocale } from "../../i18n/product-locale";
import { studyTerm, studyText } from "../../i18n/study-copy";
import { StudyHelp } from "./StudyHelp";
import { Fragment, useEffect, useRef, useState } from "react";
import { ComboCards } from "../../shared/ui";
import type { ResultRow } from "./ResultViews";
import { comboHand, comboKey } from "./workbench-data";
import { actionLabel, type ActionSizeContext } from "./action-label";
import { handClasses } from "../study/domain";
import {
  EvContributionBar,
  EvOutcomeLegend,
  EvProbabilityBar,
  evOutcomes,
  evBb as bb,
  evPercent,
} from "./EvOutcomeCharts";

export type HuAttribution = {
  solution: { id: string; contentHash: string };
  player: 0 | 1;
  visitedNodes: number;
  limit: number;
  unit: "bb";
  referenceEv?: "frozen-strategy-replay";
  page?: { query: string; offset: number; total: number; next?: number };
  runout?: {
    card: string;
    cards?: string[];
    action?: string;
    eventByCombo: Record<string, number>;
  };
  conditional?: { action: string; reachByCombo: Record<string, number> };
  rows: (
    | {
        combo: string;
        coverage: "zero-reach";
        probabilities: null;
        contributions: null;
      }
    | {
        combo: string;
        coverage: "available";
        probabilities: number[];
        contributions: number[];
        totalEv: number;
        nodeEv: number;
        cachedNodeEv?: number;
      }
  )[];
};

export function HuAttributionView({
  extendedBudget = false,
  identity,
  fetchAttribution,
  rows,
  scale,
  actions,
  board,
  sizeContext,
  onInspect,
}: {
  identity: string;
  fetchAttribution: (
    limit: number,
    actionIndex?: number,
    riverCards?: string[],
  ) => Promise<HuAttribution>;
  extendedBudget?: boolean;
  rows: ResultRow[];
  scale: number;
  actions: string[];
  board: string[];
  sizeContext?: ActionSizeContext;
  onInspect: (combo: string) => void;
}) {
  const [limit, setLimit] = useState(
    extendedBudget && board.length === 4 ? 32768 : 512,
  );
  const [actionIndex, setActionIndex] = useState<number>();
  const [riverCard, setRiverCard] = useState("");
  const [riverCards, setRiverCards] = useState<string[]>([]);
  const [status, setStatus] = useState<"idle" | "busy" | "done" | "error">(
    "idle",
  );
  const [data, setData] = useState<HuAttribution>();
  const [message, setMessage] = useState("");
  const [configChanged, setConfigChanged] = useState(false);
  const [mode, setMode] = useState<"table" | "matrix">("table");
  const [hand, setHand] = useState<string>();
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string>();
  const [sort, setSort] = useState<{
    metric: "ev" | "weight";
    descending: boolean;
  }>({
    metric: "weight",
    descending: true,
  });
  const epoch = useRef(0);
  const nodeBudgetExceeded = message.includes(studyText("attributionTraversalExceededTheNodeBudget"));
  const nextBudget = [
    2048,
    4096,
    ...(extendedBudget ? [32768, 65536] : []),
  ].find((v) => v > limit);
  useEffect(
    () => () => {
      epoch.current++;
    },
    [identity],
  );
  function invalidateQuery() {
    epoch.current++;
    setData(undefined);
    setStatus("idle");
    setExpanded(undefined);
    setHand(undefined);
    setQuery("");
    setMessage("");
    setConfigChanged(true);
  }
  async function run() {
    setConfigChanged(false);
    const current = ++epoch.current;
    setStatus("busy");
    setData(undefined);
    setHand(undefined);
    setQuery("");
    setExpanded(undefined);
    setMessage("");
    try {
      const next = await fetchAttribution(
        limit,
        actionIndex,
        riverCards.length ? riverCards : undefined,
      );
      if (current === epoch.current) {
        setData(next);
        setStatus("done");
      }
    } catch (error) {
      if (current === epoch.current) {
        setMessage(String(error));
        setStatus("error");
      }
    }
  }
  const byHand = new Map(rows.map((r) => [comboKey(r.combo), r]));
  const q = query.toUpperCase().replace(/[^AKQJT2-9SHDCO]/g, "");
  const exact = q.length === 4 ? comboKey(q) : null;
  const weight = (combo: string) => {
    const current = byHand.get(comboKey(combo))?.conditionalProbability ?? null;
    if (data?.runout)
      return current === null
        ? null
        : current * (data.runout.eventByCombo[comboKey(combo)] ?? 0);
    return data?.conditional
      ? (data.conditional.reachByCombo[comboKey(combo)] ?? null)
      : current;
  };
  const compare = (left: number | null, right: number | null) => {
    if (left === null) return right === null ? 0 : 1;
    if (right === null) return -1;
    return sort.descending ? right - left : left - right;
  };
  const observed = data?.rows
    .filter((r) => {
      const label = byHand.get(comboKey(r.combo))?.hand ?? comboHand(r.combo);
      return (
        (!hand || hand === label) &&
        (!q ||
          (exact
            ? comboKey(r.combo) === exact
            : label.toUpperCase().startsWith(q) ||
              r.combo.toUpperCase().includes(q)))
      );
    })
    .sort((a, b) => {
      const metric = (r: NonNullable<HuAttribution["rows"]>[number]) =>
        r.coverage !== "available"
          ? null
          : sort.metric === "weight"
            ? weight(r.combo)
            : r.totalEv;
      return compare(metric(a), metric(b)) || a.combo.localeCompare(b.combo);
    });
  const changeSort = (metric: "ev" | "weight") =>
    setSort((last) => ({
      metric,
      descending: last.metric === metric ? !last.descending : true,
    }));
  const group = (h: string) => {
    if (!data) return null;
    const refs = rows.filter((r) => r.hand === h && (weight(r.combo) ?? 0) > 0);
    const items = new Map(data.rows.map((r) => [comboKey(r.combo), r]));
    const mass = refs.reduce((n, r) => n + (weight(r.combo) ?? 0), 0);
    if (!(mass > 0)) return null;
    const out = evOutcomes.map(() => 0);
    for (const r of refs) {
      const a = items.get(comboKey(r.combo));
      if (!a || a.coverage !== "available") return null;
      a.probabilities.forEach(
        (v, i) => (out[i] += (v * weight(r.combo)!) / mass),
      );
    }
    return out;
  };
  return (
    <div className="hu-ev-attribution">
      <div className="hu-report-options">
        <strong aria-label={studyText("attributionStreet")}>
          {board.length === 5 ? studyText("riverFixedBoard") : studyText("turn")}
        </strong>
        {!!actions.length && (
          <label>{studyText("action")}{" "}
            <select
              aria-label={studyText("actionForEvBreakdown")}
              value={actionIndex ?? "all"}
              disabled={status === "busy"}
              onChange={(event) => {
                setActionIndex(
                  event.target.value === "all"
                    ? undefined
                    : Number(event.target.value),
                );
                invalidateQuery();
              }}
            >
              <option value="all">{studyText("nodeMixedStrategy")}</option>
              {actions.map((action, index) => (
                <option key={action} value={index}>
                  {actionLabel(action, sizeContext, getProductLocale())}
                </option>
              ))}
            </select>
          </label>
        )}
        {board.length === 4 && (
          <label>{studyText("addRiverCard")}{" "}
            <select
              aria-label={studyText("riverCardsForEvBreakdown")}
              value={riverCard}
              disabled={status === "busy"}
              onChange={(event) => {
                const next = event.target.value;
                setRiverCard(next);
                setRiverCards((last) =>
                  next ? [...new Set([...last, next])] : [],
                );
                invalidateQuery();
              }}
            >
              <option value="">{studyText("allOutcomes")}</option>
              {["s", "h", "d", "c"].map((suit, i) => (
                <optgroup key={suit} label={["♠", "♥", "♦", "♣"][i]}>
                  {[..."AKQJT98765432"]
                    .map((rank) => rank + suit)
                    .filter((card) => !board.includes(card))
                    .map((card) => (
                      <option value={card} key={card}>
                        {card[0]}
                        {["♠", "♥", "♦", "♣"][i]}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </label>
        )}
        {board.length === 4 && riverCards.length > 0 && (
          <div className="hu-ev-out-cards" aria-label={studyText("selectedRiverCards")}>
            <span>
              {riverCards.length} / {52 - board.length}{studyText("candidates")}</span>
            {riverCards.map((card) => (
              <button
                key={card}
                type="button"
                disabled={status === "busy"}
                aria-label={studyText("removeRiver") + card}
                onClick={() => {
                  const next = riverCards.filter((item) => card !== item);
                  setRiverCards(next);
                  setRiverCard(next.at(-1) ?? "");
                  invalidateQuery();
                }}
              >
                {card[0]}
                {
                  (
                    { s: "♠", h: "♥", d: "♦", c: "♣" } as Record<
                      string,
                      string
                    >
                  )[card[1]]
                }{" "}
                ×
              </button>
            ))}
            <button
              type="button"
              disabled={status === "busy"}
              onClick={() => {
                setRiverCards([]);
                setRiverCard("");
                invalidateQuery();
              }}
            >{studyText("clearRiverSelectionAndShowAllOutcomes")}</button>
          </div>
        )}
        <label>{studyText("nodeBudget")}{" "}
          <select
            aria-label={studyText("evBreakdownNodeBudget")}
            value={limit}
            onChange={(e) => {
              setLimit(Number(e.target.value));
              invalidateQuery();
            }}
            disabled={status === "busy"}
          >
            <option value={512}>512</option>
            <option value={2048}>2048</option>
            <option value={4096}>4096</option>
            {extendedBudget && (
              <>
                <option value={32768}>32768</option>
                <option value={65536}>65536</option>
              </>
            )}
          </select>
        </label>
        <StudyHelp label={studyText("nodeBudgetAndEvContributions")}>
          <p>{studyText("theBudgetLimitsNodesVisitedNotArithmeticPrecision")}</p>
          <p>{studyText("outcomeProbabilitiesSumTo100ContributionsStartAt")}</p>
        </StudyHelp>
        <button
          className="ev-run"
          disabled={status === "busy"}
          onClick={() => void run()}
        >
          {status === "done" ? studyText("reloadEvBreakdown") : studyText("loadEvBreakdown")}
        </button>
        {data && (
          <>
            <button
              aria-pressed={mode === "table"}
              onClick={() => setMode("table")}
            >{studyText("table")}</button>
            <button
              aria-pressed={mode === "matrix"}
              onClick={() => setMode("matrix")}
            >{studyText("matrix")}</button>
          </>
        )}
        {data && mode === "table" && (
          <label>{studyText("hand")}{" "}
            <input
              type="search"
              aria-label={studyText("searchEvByHand")}
              value={query}
              placeholder={studyText("aaOrAcad")}
              onChange={(event) => {
                setQuery(event.target.value);
                setExpanded(undefined);
              }}
            />
          </label>
        )}
        {hand && (
          <button onClick={() => setHand(undefined)}>{studyText("clear")}{hand}{studyText("filter")}</button>
        )}
      </div>
      {status === "idle" && configChanged && (
        <p role="status" className="study-idle">{studyText("queryChangedReloadToApply")}</p>
      )}
      {status === "busy" && <p role="status">{studyText("readingOutcomes")}</p>}
      {status === "error" && (
        <div className="hu-ev-error">
          <p role="alert">
            {message.replace(/^(?:Error:\s*)?(?:[A-Z_]+\s*·\s*)?/, "")}
            {nodeBudgetExceeded &&
              (board.length === 4
                ? studyText("incompleteAttributionHiddenNarrowTheRiverCardsOr")
                : studyText("incompleteAttributionHiddenRaiseTheBudgetOrChoose"))}
          </p>
          {nodeBudgetExceeded && nextBudget && (
            <button
              type="button"
              onClick={() => {
                setLimit(nextBudget);
                invalidateQuery();
              }}
            >{studyText("setNodeBudgetTo")}{nextBudget}
            </button>
          )}
        </div>
      )}
      {data && (
        <>
          <EvOutcomeLegend />
          <div className="ev-meta">
            <span aria-label={studyText("evBreakdownMethodology")}>
              {data.runout
                ? studyText("riversOnly") +
                  (data.runout.cards ?? [data.runout.card]).join("、") +
                  " · " +
                  (data.runout.action
                    ? actionLabel(data.runout.action, sizeContext, getProductLocale())
                    : studyText("mixedStrategy")) +
                  studyText("excludesTurnTerminals")
                : data.conditional
                  ? studyText("selectedActionIncrementalInvestmentDeducted")
                  : board.length === 5
                    ? studyText("thisRiverAllOutcomes")
                    : studyText("turnAndRiverAllOutcomes")}
            </span>
            {(data.runout || data.conditional) && <span>{studyText("theRightPanelUsesTheCompleteNode")}</span>}
            <span title={studyText("nodesVisitedNodeBudget")}>{studyText("node")}{data.visitedNodes} / {data.limit}
            </span>
            {mode === "table" && (
              <span aria-live="polite">{studyText("combos2")}{observed?.length ?? 0} / {data.rows.length}
              </span>
            )}
          </div>
          {data.referenceEv === "frozen-strategy-replay" && (
            <p>{studyText("recomputedFromCompressedStrategyDetailsIncludeCachedEv")}</p>
          )}
          {mode === "matrix" ? (
            <div className="hu-ev-matrix" aria-label={studyText("outcomeProbabilitiesByHand")}>
              {handClasses.map(({ label }) => {
                const values = group(label);
                return (
                  <button
                    key={label}
                    type="button"
                    disabled={!values}
                    aria-label={studyText("view") + label + studyText("evBreakdown2")}
                    onClick={() => {
                      setHand(label);
                      setQuery("");
                      setExpanded(undefined);
                      setMode("table");
                    }}
                  >
                    {studyTerm(label)}
                    {values && <EvProbabilityBar values={values} />}
                  </button>
                );
              })}
            </div>
          ) : (
            <table aria-label={studyText("terminalEvBreakdown")}>
              <thead>
                <tr>
                  <th>{studyText("combos2")}</th>
                  <th
                    scope="col"
                    aria-sort={
                      sort.metric === "weight"
                        ? sort.descending
                          ? "descending"
                          : "ascending"
                        : "none"
                    }
                  >
                    <button type="button" onClick={() => changeSort("weight")}>
                      {data.runout
                        ? studyText("reachWeightOnThisRiver")
                        : data.conditional
                          ? studyText("actionReachWeight")
                          : studyText("currentRangeShare")}
                    </button>
                  </th>
                  <th
                    scope="col"
                    aria-sort={
                      sort.metric === "ev"
                        ? sort.descending
                          ? "descending"
                          : "ascending"
                        : "none"
                    }
                  >
                    <button type="button" onClick={() => changeSort("ev")}>{studyText("totalEvBb")}</button>
                  </th>
                  <th>{studyText("outcomeProbability")}</th>
                  <th>{studyText("evContributionBb")}</th>
                </tr>
              </thead>
              <tbody>
                {observed?.length === 0 && (
                  <tr>
                    <td colSpan={5}>{studyText("noHandsMatch")}</td>
                  </tr>
                )}
                {observed?.map((a) => (
                  <Fragment key={a.combo}>
                    <tr>
                      <td>
                        <button
                          type="button"
                          aria-label={studyText("view") + a.combo}
                          onClick={() => onInspect(a.combo)}
                          disabled={a.coverage !== "available"}
                        >
                          <ComboCards combo={a.combo} />
                        </button>
                      </td>
                      <td>
                        {weight(a.combo) === null
                          ? "—"
                          : formatProbability(weight(a.combo)!,{digits:2})}
                      </td>
                      {a.coverage === "zero-reach" ? (
                        <td colSpan={3}>{studyText("zeroReachAttributionUnavailable")}</td>
                      ) : (
                        <>
                          <td>{bb(a.totalEv * scale)}</td>
                          <td>
                            <EvProbabilityBar values={a.probabilities} />
                          </td>
                          <td>
                            <EvContributionBar
                              values={a.contributions.map(
                                (value) => value * scale,
                              )}
                            />
                            <button
                              type="button"
                              aria-expanded={expanded === a.combo}
                              aria-label={studyText("expand") + a.combo + studyText("attributionValues")}
                              onClick={() =>
                                setExpanded(
                                  expanded === a.combo ? undefined : a.combo,
                                )
                              }
                            >
                              {expanded === a.combo ? studyText("collapse") : studyText("details")}
                            </button>
                          </td>
                        </>
                      )}
                    </tr>
                    {expanded === a.combo && a.coverage === "available" && (
                      <tr>
                        <td colSpan={5}>
                          {a.cachedNodeEv !== undefined && (
                            <p aria-label={studyText("fixedStrategyEvVsQuantizedCache")}>{studyText("fixedStrategyEvaluation")}{(a.nodeEv * scale).toFixed(6)}{studyText("bbQuantizedCache")}{(a.cachedNodeEv * scale).toFixed(6)}{" "}{studyText("bbDifference")}{" "}
                              {((a.nodeEv - a.cachedNodeEv) * scale).toFixed(6)}{" "}
                              bb
                            </p>
                          )}
                          <table
                            className="hu-ev-exact"
                            aria-label={studyText("attributionValues2") + a.combo}
                          >
                            <thead>
                              <tr>
                                <th>{studyText("outcome")}</th>
                                <th>{studyText("probability")}</th>
                                <th>{studyText("evContributionBb")}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {evOutcomes.map(({ label, color }, i) => (
                                <tr key={label}>
                                  <th scope="row">
                                    <i
                                      className="ev-key"
                                      style={{ background: color }}
                                    />
                                    {studyTerm(label)}
                                  </th>
                                  <td>{evPercent(a.probabilities[i])}</td>
                                  <td>{bb(a.contributions[i] * scale)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}
