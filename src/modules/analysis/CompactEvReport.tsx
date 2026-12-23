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
import "./compact-ev-report.css";

type Report = { value: OfflineEvBreakdown } | { error: string };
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
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState<{
    attempt: number;
    report: Report;
  }>();
  const [mode, setMode] = useState<"table" | "matrix">("table");
  const [search, setSearch] = useState(presentation?.combo ?? "");
  const [hand, setHand] = useState("");
  const [expanded, setExpanded] = useState(comboKey(presentation?.combo ?? ""));
  const [sort, setSort] = useState<{ by: Sort; descending: boolean }>({
    by: "totalEv",
    descending: true,
  });
  const scroll = useRef<HTMLDivElement>(null);
  const report = response?.attempt === attempt ? response.report : undefined;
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
        if (!response.ok)
          throw Error(
            value.code === "EV_BREAKDOWN_LIMIT"
              ? "该节点的终局超过读取上限。可以进入更深的行动节点或选定河牌后查看。"
              : "无法读取当前节点的 EV 构成。",
          );
        if (
          value.key !== id ||
          value.path !== path ||
          value.seat !== seat ||
          value.combo !== null ||
          !Array.isArray(value.rows)
        )
          throw Error("EV 构成与当前研究节点不匹配，请重试。");
        if (!abort.signal.aborted) setResponse({ attempt, report: { value } });
      })
      .catch((error) => {
        if (!abort.signal.aborted)
          setResponse({
            attempt,
            report: {
              error: error instanceof Error ? error.message : "读取报告失败。",
            },
          });
      });
    return () => abort.abort();
  }, [id, path, seat, attempt]);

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
      if (!source) return;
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
        ? "EV 构成与当前节点的可达组合不一致。"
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
    <section className="rl-ev-breakdown hu-ev-attribution" aria-label="EV 构成">
      <div className="rl-ev-toolbar">
        <input
          type="search"
          aria-label="搜索 EV 手牌"
          placeholder="搜索手牌"
          value={search}
          disabled={!model}
          onChange={(event) => {
            setSearch(event.target.value);
            setExpanded("");
            setMode("table");
            resetScroll();
          }}
        />
        <div className="rl-ev-views" role="group" aria-label="EV 构成视图">
          <button
            type="button"
            aria-pressed={mode === "table"}
            onClick={() => {
              setMode("table");
              resetScroll();
            }}
          >
            表格
          </button>
          <button
            type="button"
            aria-pressed={mode === "matrix"}
            onClick={() => {
              setMode("matrix");
              resetScroll();
            }}
          >
            矩阵
          </button>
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
        >
          返回全量
        </button>
      </div>
      <EvOutcomeLegend />
      <div className="rl-ev-status" aria-live="polite">
        {model && value ? (
          <span>
            {seat === 0 ? "OOP" : "IP"} · 范围 EV {evBb(value.nodeEv)} bb ·{" "}
            {mode === "table" ? visible?.length : model.all.length} /{" "}
            {model.all.length} 个组合
            {hand && mode === "table" ? " · " + hand : ""}
          </span>
        ) : error ? (
          <span role="alert">
            {error}{" "}
            <button type="button" onClick={() => setAttempt((n) => n + 1)}>
              重试
            </button>
          </span>
        ) : (
          <span role="status">正在读取全部可达组合的终局构成…</span>
        )}
      </div>
      {model && (
        <div className="rl-ev-results" ref={scroll}>
          {mode === "matrix" ? (
            <>
              <div
                className="hu-ev-matrix rl-ev-matrix"
                aria-label="终局概率矩阵"
              >
                {handClasses.map(({ label }) => {
                  const group = model.groups.get(label);
                  return (
                    <button
                      key={label}
                      type="button"
                      disabled={!group}
                      aria-label={label + " EV 构成"}
                      onClick={() => {
                        selectHand(label);
                        setHand(label);
                        setSearch("");
                        setExpanded("");
                        setMode("table");
                        resetScroll();
                      }}
                    >
                      <span className="rl-ev-hand-label">{label}</span>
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
              <div className="rl-ev-range" aria-label="全范围终局汇总">
                <EvProbabilityBar values={model.probabilities} />
                <dl>
                  {evOutcomes.map(({ label, color }, i) => (
                    <div key={label} style={{ borderInlineStartColor: color }}>
                      <dt>{label}</dt>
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
            <table className="rl-ev-table" aria-label="全量组合 EV 构成">
              <colgroup>
                <col />
                <col />
                <col />
                <col />
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">手牌</th>
                  <th scope="col" aria-sort={sortDirection("ownReachWeight")}>
                    <button
                      type="button"
                      onClick={() => sortColumn("ownReachWeight")}
                      title="该手牌自身的到达权重"
                    >
                      到达频率{" "}
                      <span aria-hidden="true">
                        {sortMark("ownReachWeight")}
                      </span>
                    </button>
                  </th>
                  <th scope="col" aria-sort={sortDirection("totalEv")}>
                    <button type="button" onClick={() => sortColumn("totalEv")}>
                      总 EV（bb）{" "}
                      <span aria-hidden="true">{sortMark("totalEv")}</span>
                    </button>
                  </th>
                  <th scope="col">终局概率</th>
                  <th
                    scope="col"
                    title="按全表共同尺度，左为负贡献，右为正贡献"
                  >
                    EV 贡献（bb）
                  </th>
                </tr>
              </thead>
              <tbody>
                {!visible?.length && (
                  <tr>
                    <td colSpan={5}>没有符合条件的手牌。</td>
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
                          aria-label={"展开 " + row.combo + " EV 明细"}
                          onClick={() => {
                            setExpanded(expanded === row.key ? "" : row.key);
                            inspect(row.combo);
                          }}
                        >
                          <ComboCards combo={row.combo} />
                        </button>
                      </td>
                      <td>{evPercent(row.ownReachWeight)}</td>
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
                          <table aria-label={row.combo + " 六类终局明细"}>
                            <thead>
                              <tr>
                                <th>终局类别</th>
                                <th>发生概率</th>
                                <th>EV 贡献（bb）</th>
                              </tr>
                            </thead>
                            <tbody>
                              {evOutcomes.map(({ label, color }, i) => (
                                <tr key={label}>
                                  <th scope="row">
                                    <i style={{ background: color }} />
                                    {label}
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
