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
}: {
  solution: RealSolution;
  bigBlind?: number;
  view: ChanceReportView;
  onView: (v: ChanceReportView | undefined) => void;
  onNavigate: (path: TurnPath, labels: string[]) => void;
  call: <T>(tool: RealTool, input?: Record<string, unknown>) => Promise<T>;
}) {
  const [rows, setRows] = useState<ChanceReportRow[]>([]);
  const [domain, setDomain] = useState(0);
  const [publicDomain, setPublicDomain] = useState(0);
  const [progress, setProgress] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"table" | "chart">("table");
  const [rank, setRank] = useState("");
  const [suit, setSuit] = useState("");
  const ticket = useRef(0);
  const cache = useRef(
    new Map<string, { rows: ChanceReportRow[]; domain: number }>(),
  );
  const identity = JSON.stringify([solution.ref.contentHash, view.path]);
  useEffect(() => {
    ++ticket.current;
    setBusy(false);
    setProgress("");
    setRank("");
    setSuit("");
    setMode("table");
    const saved = cache.current.get(identity);
    setRows(saved?.rows ?? []);
    setDomain(saved?.domain ?? 0);
    return () => {
      ++ticket.current;
    };
  }, [identity]);
  async function run() {
    const id = ++ticket.current;
    setBusy(true);
    setRows([]);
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
      cache.current.set(identity, { rows: output, domain: cards.length });
      setProgress(
        `已查询 ${output.length} / ${cards.length} 张合法公牌；缺失单列`,
      );
    } catch (e) {
      if (ticket.current === id) setProgress(String(e));
    } finally {
      if (ticket.current === id) setBusy(false);
    }
  }
  // Cache native values. Changing BB re-renders these values without stale scaled entries.
  const displayRows = rows.map((row) =>
    displayChanceReportRow(row, solution.queryModel, bigBlind),
  );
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
      <h3>同一固定解 · 转河牌报告</h3>
      <p>
        当前机会节点引擎可发牌域：{rows.length} / {domain || "待查询"}
        ；仅排除已有公牌的牌域为 {publicDomain || "待查询"} 张
        。每行保持双方完整到达范围；发牌概率来自该节点双方私牌联合阻断。不同动作菜单按标签逐行列出。固定私牌可使部分公牌被引擎排除；未返回的牌不另填数值。本表不是任意牌面策略库。
      </p>
      <button disabled={busy} onClick={() => void run()}>
        {rows.length ? "重新查询公牌报告" : "查询完整公牌报告"}
      </button>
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
      <button onClick={() => onNavigate(view.path, view.labels)}>
        回到报告起点
      </button>
      <button onClick={() => onView(undefined)}>关闭公牌报告</button>
      <div className="hu-report-options">
        <label>
          报告排序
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
      </div>
      <p role="status">{progress}</p>
      <p>
        全牌域条件均值 OOP EV{" "}
        {number(chanceReportMean(displayRows, domain, "ev0"))} bb · IP EV{" "}
        {number(chanceReportMean(displayRows, domain, "ev1"))} bb · OOP EQ{" "}
        {number(chanceReportMean(displayRows, domain, "eq0"), true)}
        。未读全、失败、零到达不填零；不把此局部解称为全局GTO。
      </p>
      <div className="hu-report-options">
        <button
          type="button"
          aria-pressed={mode === "table"}
          onClick={() => setMode("table")}
        >
          表格
        </button>
        <button
          type="button"
          aria-pressed={mode === "chart"}
          onClick={() => setMode("chart")}
        >
          图形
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
        <small>
          显示 {visible.length} / {rows.length} 条已读结果；汇总仍用完整牌域。
        </small>
      </div>
      {rows.length > 0 && !visible.length && <p>没有符合筛选的已读牌面。</p>}
      {mode === "chart" ? (
        <HuReportPlot rows={visible} onOpen={openCard} />
      ) : (
        <div style={{ overflow: "auto", maxHeight: 440 }}>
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
                                background: actionColor(
                                  v.action,
                                  row.actions.map((a) => a.action),
                                ),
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
