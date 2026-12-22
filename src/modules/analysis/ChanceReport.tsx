import { StudyHelp } from "./StudyHelp";
import { Card } from "../../shared/ui";
import { comboSuitSymbols } from "./combo-slot-matrix";
import { useEffect, useRef, useState } from "react";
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
  v === null ? "未知" : pct ? `${(v * 100).toFixed(2)}%` : v.toFixed(4);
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
      fixed: { identity: string; rows: ChanceReportRow[] };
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
  const [rows, setRows] = useState<ChanceReportRow[]>([]);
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
      setRows(fixed.rows);
      setDomain(fixed.rows.length);
      setPublicDomain(fixed.rows.length);
      setProgress(`已查询 ${fixed.rows.length} / ${fixed.rows.length}`);
      return;
    }
    const saved = cache.current.get(identity);
    setRows(saved?.rows ?? []);
    setDomain(saved?.domain ?? 0);
    setPublicDomain(saved?.publicDomain ?? 0);
    if (saved) setProgress(`已查询 ${saved.rows.length} / ${saved.domain}`);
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
    setProgress("读取同解机会节点…");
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
        throw Error("报告起点不是同一固定解的机会节点");
      const cards = root.node.chanceCards;
      setDomain(cards.length);
      setPublicDomain(52 - root.node.board.length);
      for (const item of cards) {
        if (ticket.current !== id) return;
        setProgress(
          `读取 ${output.length + 1} / ${cards.length} · ${item.card[0]}${comboSuitSymbols[item.card[1]]}`,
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
            status: `未覆盖/读取失败：${String(e)}`,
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
      setProgress(`已查询 ${output.length} / ${cards.length}`);
    } catch (e) {
      if (ticket.current === id) setProgress(String(e));
    } finally {
      if (ticket.current === id) setBusy(false);
    }
  }
  // Cache native values. Changing BB re-renders these values without stale scaled entries.
  const displayRows = rows.map((row) =>
    displayChanceReportRow(row, solution?.queryModel, bigBlind),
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
    <section className="hu-chance-report" aria-label="同解公牌报告">
      <div className="report-heading">
        <h3>公共牌报告</h3>
        <StudyHelp label="公共牌报告口径">
          <p>
            只比较同一固定解的下一张公共牌。发牌概率考虑双方到达范围和私牌阻断。
          </p>
          <p>
            全域均值按发牌概率加权，筛选只改变列表和图形。未读全或有正概率缺值时不显示该项均值。
          </p>
          <p>灰纹表示数据缺失或不适用。各牌面的可用行动可能不同。</p>
          {!!publicDomain && (
            <p>
              排除公共牌后剩余 {publicDomain} 张，引擎可发 {domain} 张。
            </p>
          )}
        </StudyHelp>
        <span role="status">{progress}</span>
        {!fixed && (
          <button
            aria-label={rows.length ? "重新查询公牌报告" : "查询完整公牌报告"}
            disabled={busy}
            onClick={() => void run()}
          >
            {rows.length ? "重新查询" : "查询全部"}
          </button>
        )}
        {busy && (
          <button
            onClick={() => {
              ++ticket.current;
              setBusy(false);
              setProgress("已取消；已有行仅为子集，不计算跨牌均值");
            }}
          >
            取消报告查询
          </button>
        )}
        {showOrigin && (
          <button onClick={() => onNavigate(view.path, view.labels)}>
            回到报告起点
          </button>
        )}
        <button aria-label="关闭公牌报告" onClick={() => onView(undefined)}>
          关闭
        </button>
      </div>
      {rows.length > 0 && (
        <div className="report-means">
          <b>全域均值</b>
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
            <small>
              未获数据 {rows.filter((r) => r.status !== "已查询").length} 张
            </small>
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
            {item === "table" ? "表格" : "图形"}
          </button>
        ))}
        <label>
          排序
          <select
            aria-label="报告排序"
            value={view.sort}
            onChange={(e) => {
              const sort = (
                ["card", "probability", "ev0", "ev1", "eq0", "eq1"] as const
              ).find((v) => v === e.target.value);
              if (sort) onView({ ...view, sort });
            }}
          >
            {[
              ["card", "公牌"],
              ["probability", "条件发牌概率"],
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
          {view.descending ? "降序" : "升序"}
        </button>
        <label>
          牌点{" "}
          <select
            aria-label="报告牌点"
            value={rank}
            onChange={(e) => setRank(e.target.value)}
          >
            <option value="">全部</option>
            {[..."AKQJT98765432"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          花色{" "}
          <select
            aria-label="报告花色"
            value={suit}
            onChange={(e) => setSuit(e.target.value)}
          >
            <option value="">全部</option>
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
          <small>
            筛选 {visible.length} / {rows.length}
          </small>
        )}
      </div>
      {rows.length > 0 && !visible.length && <p>没有符合筛选的已读牌面。</p>}
      {mode === "chart" ? (
        <HuReportPlot rows={visible} actions={chartActions} onOpen={openCard} />
      ) : (
        <div className="report-table">
          <table>
            <thead>
              <tr>
                <th>公牌</th>
                <th>条件概率</th>
                <th>OOP EV bb</th>
                <th>IP EV bb</th>
                <th>OOP EQ</th>
                <th>IP EQ</th>
                <th>当前行动方策略</th>
                <th>覆盖</th>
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
                  <td>{number(row.probability, true)}</td>
                  <td>{number(row.ev0)}</td>
                  <td>{number(row.ev1)}</td>
                  <td>{number(row.eq0, true)}</td>
                  <td>{number(row.eq1, true)}</td>
                  <td>
                    {row.actions.length
                      ? row.actions.map((v) => (
                          <span className="study-action-chip" key={v.action}>
                            <i
                              style={{
                                background: actionColor(v.action, actionDomain),
                              }}
                            />
                            {v.label} {number(v.frequency, true)}
                          </span>
                        ))
                      : "当前无行动/未知"}
                  </td>
                  <td>{row.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
