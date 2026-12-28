import { formatProbability } from "./probability-display";
import { studyTerm, studyText } from "../../i18n/study-copy";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type {
  OfflineEvBreakdown,
  OfflineTurnRow,
} from "../../../contracts/solver/offline-turn-source";
import { ComboCards } from "../../shared/ui";
import { handClasses } from "../study/domain";
import {
  EvContributionBar,
  EvOutcomeLegend,
  EvProbabilityBar,
  evBb,
  evContributionExtent,
  evOutcomes,
  evPercent,
} from "./EvOutcomeCharts";
import { comboKey } from "./workbench-data";
import { usePresentationResult, type Presentation } from "./presentation";
import { usePublishFocus, type Focus } from "./research-focus";
import { useProductLocale } from "../../i18n/product-locale";
import { fixedPolicyLimit, policyIssueText, policyLimitText, PolicyMetricFailure } from "./policy-metric-issue";
import "./compact-ev-report.css";

type Report = { value: OfflineEvBreakdown } | { error: string; fixed?: boolean };
type Sort = "totalEv" | "ownReachWeight";

export function CompactEvReport({
  presentation,
  position,
  id,
  path,
  seat,
  rows,
  focused,
  inspect,
  selectHand,
}: {
  id: string;
  path: string;
  seat: 0 | 1;
  rows: OfflineTurnRow[];
  focused?: string;
  inspect: (combo: string) => void;
  selectHand: (hand: string) => void;
  presentation?: Presentation;
  position?: Omit<Focus, "panel">;
}) {
  const {locale}=useProductLocale();
  const en=locale==="en";
  const identity=JSON.stringify([id,path,seat]);
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState<{
    identity: string;
    attempt: number;
    report: Report;
  }>();
  const [mode, setMode] = useState<"table" | "matrix">("table");
  const initialCombo = presentation?.combo ?? position?.combo ?? "";
  const [search, setSearch] = useState(initialCombo);
  const [hand, setHand] = useState("");
  const [expanded, setExpanded] = useState(comboKey(initialCombo));
  const [sort, setSort] = useState<{ by: Sort; descending: boolean }>({
    by: "totalEv",
    descending: true,
  });
  const scroll = useRef<HTMLDivElement>(null);
  const report = response?.identity === identity && response.attempt === attempt ? response.report : undefined;
  const value = report && "value" in report ? report.value : undefined;

  useEffect(() => {
    const abort = new AbortController();
    const query = new URLSearchParams({
      profile: "solutions",
      board: id,
      path,
      report: "ev-breakdown",
      player: String(seat),
    });
    void fetch("/api/analysis/offline-turn?" + query, {
      signal: abort.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        const value = await response.json();
        if (!response.ok && (value?.code?.startsWith("POLICY_VALUE_") || value?.code==="BUSY"))
          throw new PolicyMetricFailure(value);
        if (!response.ok)
          throw Error(
            value.code === "EV_BREAKDOWN_LIMIT"
              ? studyText("theOutcomeTraversalExceedsTheNodeLimitSelect")
              : studyText("cannotReadEvBreakdownForThisNode"),
          );
        if (
          value.key !== id ||
          value.path !== path ||
          value.seat !== seat ||
          value.combo !== null ||
          !Array.isArray(value.rows)
        )
          throw Error(studyText("evBreakdownDoesNotMatchTheCurrentNode"));
        if (!abort.signal.aborted) setResponse({ identity, attempt, report: { value } });
      })
      .catch((error) => {
        if (!abort.signal.aborted)
          setResponse({
            identity,
            attempt,
            report: error instanceof PolicyMetricFailure ? {
              fixed:fixedPolicyLimit(error.message),
              error:[policyIssueText(error.message,en),policyLimitText(error.limitDetail,en)].filter(Boolean).join(" "),
            } : {
              error: error instanceof Error ? error.message : studyText("couldNotLoadReport"),
            },
          });
      });
    return () => abort.abort();
  }, [id, path, seat, attempt, identity, en]);

  const model = useMemo(() => {
    if (!value) return;
    const reached = new Map(
      rows
        .filter((row) => row.availability === "available")
        .map((row) => [comboKey(row.combo), row]),
    );
    const groups = new Map<string, { mass: number; probabilities: number[] }>();
    const probabilities = evOutcomes.map(() => 0);
    const contributions = evOutcomes.map(() => 0);
    const combos = value.rows.map((row) => {
      const key = comboKey(row.combo);
      const source = reached.get(key);
      if (!source || source.conditionalProbability==null || Math.abs(source.conditionalProbability-row.reach)>1e-7) return;
      reached.delete(key);
      const group = groups.get(source.hand) ?? {
        mass: 0,
        probabilities: evOutcomes.map(() => 0),
      };
      group.mass += row.reach;
      row.probabilities.forEach((probability, i) => {
        group.probabilities[i] += row.reach * probability;
        probabilities[i] += row.reach * probability;
        contributions[i] += row.reach * row.contributions[i];
      });
      groups.set(source.hand, group);
      return {
        ...row,
        key,
        hand: source.hand,
        ownReachWeight: source.ownReachWeight,
      };
    });
    if (reached.size || combos.some((row) => !row)) return;
    const all = combos.filter((row) => row !== undefined);
    return {
      all,
      groups,
      probabilities,
      contributions,
      extent: Math.max(
        0.001,
        ...all.map((row) => evContributionExtent(row.contributions)),
      ),
    };
  }, [rows, value]);
  const visible = useMemo(() => {
    const query = search
      .toUpperCase()
      .replace(/[♠♥♦♣]/g, (suit) => "SHDC"["♠♥♦♣".indexOf(suit)])
      .replace(/[^AKQJT2-9SHDCO]/g, "");
    const exact =
      query.length === 4 && /^(?:[AKQJT2-9][SHDC]){2}$/.test(query)
        ? comboKey(query)
        : "";
    return model?.all
      .filter(
        (row) =>
          (!hand || row.hand === hand) &&
          (!query ||
            (exact
              ? row.key === exact
              : row.hand.toUpperCase().startsWith(query) ||
                row.combo.toUpperCase().includes(query))),
      )
      .sort(
        (a, b) =>
          (sort.descending
            ? b[sort.by] - a[sort.by]
            : a[sort.by] - b[sort.by]) || a.key.localeCompare(b.key),
      );
  }, [model, hand, search, sort]);
  const error =
    report && "error" in report
      ? report.error
      : value && !model
        ? studyText("theEvBreakdownDoesNotMatchTheReachable")
        : undefined;
  const requested = presentation?.combo && comboKey(presentation.combo);
  const inspected = position?.combo && comboKey(position.combo);
  const detail =
    mode === "table" &&
    inspected &&
    (expanded === inspected || (focused && comboKey(focused) === inspected))
      ? visible?.find((row) => row.key === inspected)
      : undefined;
  const selectedHand = hand || position?.hand;
  const visibleHand =
    mode === "table" && selectedHand && visible?.some((row) => row.hand === selectedHand)
      ? selectedHand
      : undefined;
  usePublishFocus(
    position && model
      ? {
          ...position,
          panel: "ev",
          hand: detail?.hand ?? visibleHand,
          combo: detail?.combo,
        }
      : null,
  );
  usePresentationResult(
    presentation,
    !report
      ? undefined
      : !!visible?.length &&
          mode === "table" &&
          (!requested ||
            (expanded === requested &&
              visible[0].key === requested &&
              !!focused &&
              comboKey(focused) === requested)),
    {panel:"ev",combo:detail?.combo},
  );
  const resetScroll = () => scroll.current?.scrollTo({ top: 0 });
  const sortColumn = (by: Sort) => {
    setSort((last) => ({ by, descending: last.by !== by || !last.descending }));
    resetScroll();
  };
  const sortDirection = (by: Sort) =>
    sort.by === by ? (sort.descending ? "descending" : "ascending") : "none";
  const sortMark = (by: Sort) =>
    sort.by === by ? (sort.descending ? "↓" : "↑") : "";

  return (
    <section className="rl-ev-breakdown hu-ev-attribution" aria-label={studyText("evBreakdown")}>
      <div className="rl-ev-toolbar">
        <input
          type="search"
          aria-label={studyText("searchEvByHand")}
          placeholder={studyText("searchHands")}
          value={search}
          disabled={!model}
          onChange={(event) => {
            setSearch(event.target.value);
            setExpanded("");
            setMode("table");
            resetScroll();
          }}
        />
        <div className="rl-ev-views" role="group" aria-label={studyText("evBreakdownView")}>
          <button
            type="button"
            aria-pressed={mode === "table"}
            onClick={() => {
              setMode("table");
              resetScroll();
            }}
          >{studyText("table")}</button>
          <button
            type="button"
            aria-pressed={mode === "matrix"}
            onClick={() => {
              setMode("matrix");
              resetScroll();
            }}
          >{studyText("matrix")}</button>
        </div>
        <button
          type="button"
          disabled={!hand && !search && !expanded && mode === "table"}
          onClick={() => {
            setHand("");
            setSearch("");
            setExpanded("");
            setMode("table");
            resetScroll();
          }}
        >{studyText("showAll")}</button>
      </div>
      <EvOutcomeLegend />
      <div className="rl-ev-status" aria-live="polite">
        {model && value ? (
          <span>
            {seat === 0 ? "OOP" : "IP"}{studyText("rangeEv")}{evBb(value.nodeEv)} bb ·{" "}
            {mode === "table" ? visible?.length : model.all.length} /{" "}
            {model.all.length}{studyText("combos")}{hand && mode === "table" ? " · " + hand : ""}
          </span>
        ) : error ? (
          <span role="alert">
            {error}{" "}
            {!(report && "error" in report && report.fixed) &&
              <button type="button" onClick={() => setAttempt((n) => n + 1)}>{studyText("retry")}</button>}
          </span>
        ) : (
          <span role="status">{studyText("readingOutcomesForAllReachableCombos")}</span>
        )}
      </div>
      {model && (
        <div className="rl-ev-results" ref={scroll}>
          {mode === "matrix" ? (
            <>
              <div
                className="hu-ev-matrix rl-ev-matrix"
                aria-label={studyText("outcomeProbabilitiesByHand")}
              >
                {handClasses.map(({ label }) => {
                  const group = model.groups.get(label);
                  return (
                    <button
                      key={label}
                      type="button"
                      disabled={!group}
                      aria-label={label + studyText("evBreakdown2")}
                      onClick={() => {
                        selectHand(label);
                        setHand(label);
                        setSearch("");
                        setExpanded("");
                        setMode("table");
                        resetScroll();
                      }}
                    >
                      <span className="rl-ev-hand-label">{studyTerm(label)}</span>
                      {group && (
                        <EvProbabilityBar
                          values={group.probabilities.map(
                            (weight) => weight / group.mass,
                          )}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
              <div className="rl-ev-range" aria-label={studyText("fullRangeOutcomeSummary")}>
                <EvProbabilityBar values={model.probabilities} />
                <dl>
                  {evOutcomes.map(({ label, color }, i) => (
                    <div key={label}>
                      <dt><i className="rl-outcome-swatch" aria-hidden="true" style={{background:color}}/>{studyTerm(label)}</dt>
                      <dd>
                        {evPercent(model.probabilities[i])}{" "}
                        <small>{evBb(model.contributions[i])} bb</small>
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            </>
          ) : (
            <table className="rl-ev-table" aria-label={studyText("evBreakdownForAllCombos")}>
              <colgroup>
                <col />
                <col />
                <col />
                <col />
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">{studyText("hand")}</th>
                  <th scope="col" aria-sort={sortDirection("ownReachWeight")}>
                    <button
                      type="button"
                      onClick={() => sortColumn("ownReachWeight")}
                      title={studyText("thisHandSOwnReachWeight")}
                    >{studyText("reachFrequency")}{" "}
                      <span aria-hidden="true">
                        {sortMark("ownReachWeight")}
                      </span>
                    </button>
                  </th>
                  <th scope="col" aria-sort={sortDirection("totalEv")}>
                    <button type="button" onClick={() => sortColumn("totalEv")}>{studyText("totalEvBb")}{" "}
                      <span aria-hidden="true">{sortMark("totalEv")}</span>
                    </button>
                  </th>
                  <th scope="col">{studyText("outcomeProbability")}</th>
                  <th
                    scope="col"
                    title={studyText("sharedScaleNegativeContributionsToTheLeftPositive")}
                  >{studyText("evContributionBb")}</th>
                </tr>
              </thead>
              <tbody>
                {!visible?.length && (
                  <tr>
                    <td colSpan={5}>{studyText("noHandsMatch")}</td>
                  </tr>
                )}
                {visible?.map((row) => (
                  <Fragment key={row.key}>
                    <tr
                      data-combo={row.combo}
                      data-focused={!!focused && row.key === comboKey(focused)}
                    >
                      <td>
                        <button
                          type="button"
                          aria-expanded={expanded === row.key}
                          aria-label={studyText("expand") + row.combo + studyText("evDetails")}
                          onClick={() => {
                            setExpanded(expanded === row.key ? "" : row.key);
                            inspect(row.combo);
                          }}
                        >
                          <ComboCards combo={row.combo} />
                        </button>
                      </td>
                      <td>{formatProbability(row.ownReachWeight,{digits:2})}</td>
                      <td>{evBb(row.totalEv)}</td>
                      <td>
                        <EvProbabilityBar values={row.probabilities} />
                      </td>
                      <td>
                        <EvContributionBar
                          values={row.contributions}
                          extent={model.extent}
                        />
                      </td>
                    </tr>
                    {expanded === row.key && (
                      <tr className="rl-ev-detail">
                        <td colSpan={5}>
                          <table aria-label={row.combo + studyText("sixOutcomeCategories")}>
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
                                    <i style={{ background: color }} />
                                    {studyTerm(label)}
                                  </th>
                                  <td>{evPercent(row.probabilities[i])}</td>
                                  <td>{evBb(row.contributions[i])}</td>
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
        </div>
      )}
    </section>
  );
}
