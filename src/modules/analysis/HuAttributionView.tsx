import { StudyHelp } from "./StudyHelp";
import { Fragment, useEffect, useRef, useState } from "react";
import { ComboCards } from "../../shared/ui";
import type { ResultRow } from "./ResultViews";
import { comboHand, comboKey } from "./workbench-data";
import { actionLabel, type ActionSizeContext } from "./action-label";
import { handClasses } from "../study/domain";
import "./HuAttributionView.css";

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
const labels = [
  "本方弃牌",
  "对手首次决定弃牌",
  "对手随后弃牌",
  "未新增投入摊牌",
  "被动投入摊牌",
  "主动投入摊牌",
];
const colors = [
  "#a4b0bc",
  "#3864c5",
  "#63bad8",
  "#61ae86",
  "#9c83bf",
  "#d67f8c",
];
const asPct = (n: number) => `${(n * 100).toFixed(1)}%`;
const reachPct = (n: number) =>
  n > 0 && n < 0.00001 ? "<0.001%" : `${(n * 100).toFixed(n < 0.01 ? 3 : 1)}%`;
const bb = (n: number) => n.toFixed(3);
const ink = (xs: number[], label: string) => (
  <div className="hu-ev-prob" aria-label={label} title={label}>
    {xs.map((x, i) => (
      <i key={i} style={{ width: 100 * x + "%", background: colors[i] }} />
    ))}
  </div>
);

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
  const nodeBudgetExceeded = message.includes("归因遍历超出节点预算");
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
  const signs = (values: number[]) => {
    const n = values.reduce((a, b) => a + (b < 0 ? -b : 0), 0),
      p = values.reduce((a, b) => a + (b > 0 ? b : 0), 0);
    const max = Math.max(n, p, 0.001);
    let left = 50,
      right = 50;
    return (
      <div
        className="hu-ev-signed"
        title={labels
          .map((l, i) => l + " " + bb(values[i] * scale) + " bb")
          .join("；")}
      >
        {values.map((v, i) => {
          const w = (50 * Math.abs(v)) / max;
          const start = v < 0 ? (left -= w) : right;
          if (v >= 0) right += w;
          return (
            <i
              key={i}
              style={{
                left: start + "%",
                width: w + "%",
                background: colors[i],
              }}
            />
          );
        })}
      </div>
    );
  };
  const group = (h: string) => {
    if (!data) return null;
    const refs = rows.filter((r) => r.hand === h && (weight(r.combo) ?? 0) > 0);
    const items = new Map(data.rows.map((r) => [comboKey(r.combo), r]));
    const mass = refs.reduce((n, r) => n + (weight(r.combo) ?? 0), 0);
    if (!(mass > 0)) return null;
    const out = colors.map(() => 0);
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
        <strong aria-label="归因街道">
          {board.length === 5 ? "河牌 · 固定牌面" : "转牌"}
        </strong>
        {!!actions.length && (
          <label>
            行动{" "}
            <select
              aria-label="EV 构成行动"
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
              <option value="all">节点混合策略</option>
              {actions.map((action, index) => (
                <option key={action} value={index}>
                  {actionLabel(action, sizeContext)}
                </option>
              ))}
            </select>
          </label>
        )}
        {board.length === 4 && (
          <label>
            添加河牌出张{" "}
            <select
              aria-label="EV 构成河牌出张"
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
              <option value="">全部终局</option>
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
          <div className="hu-ev-out-cards" aria-label="已选河牌出张">
            <span>
              {riverCards.length} / {52 - board.length} 张候选
            </span>
            {riverCards.map((card) => (
              <button
                key={card}
                type="button"
                disabled={status === "busy"}
                aria-label={"移除河牌 " + card}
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
            >
              清空出张，回到全部终局
            </button>
          </div>
        )}
        <label>
          节点预算{" "}
          <select
            aria-label="EV 构成节点预算"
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
        <StudyHelp label="节点预算与 EV 贡献">
          <p>预算限制遍历节点数，不改变精度。超出预算时可提高上限后重读。</p>
          <p>
            终局概率条合计为
            100%。贡献条以当前节点为起点，负值向左，正值向右。各行独立缩放，比较金额请看明细。
          </p>
        </StudyHelp>
        <button
          className="ev-run"
          disabled={status === "busy"}
          onClick={() => void run()}
        >
          {status === "done" ? "重新读取 EV 构成" : "读取 EV 构成"}
        </button>
        {data && (
          <>
            <button
              aria-pressed={mode === "table"}
              onClick={() => setMode("table")}
            >
              表格
            </button>
            <button
              aria-pressed={mode === "matrix"}
              onClick={() => setMode("matrix")}
            >
              矩阵
            </button>
          </>
        )}
        {data && mode === "table" && (
          <label>
            手牌{" "}
            <input
              type="search"
              aria-label="搜索 EV 手牌"
              value={query}
              placeholder="AA 或 AcAd"
              onChange={(event) => {
                setQuery(event.target.value);
                setExpanded(undefined);
              }}
            />
          </label>
        )}
        {hand && (
          <button onClick={() => setHand(undefined)}>清除 {hand} 筛选</button>
        )}
      </div>
      {status === "idle" && configChanged && (
        <p role="status" className="study-idle">
          查询条件已更改，请重新读取。
        </p>
      )}
      {status === "busy" && <p role="status">正在读取终局…</p>}
      {status === "error" && (
        <div className="hu-ev-error">
          <p role="alert">
            {message.replace(/^(?:Error:\s*)?(?:[A-Z_]+\s*·\s*)?/, "")}
            {nodeBudgetExceeded &&
              (board.length === 4
                ? "未显示不完整归因。可以缩小河牌出张范围，或选更高预算后手动重读。"
                : "未显示不完整归因。可以选更高预算，或进入更深的行动节点。")}
          </p>
          {nodeBudgetExceeded && nextBudget && (
            <button
              type="button"
              onClick={() => {
                setLimit(nextBudget);
                invalidateQuery();
              }}
            >
              将节点预算调到 {nextBudget}
            </button>
          )}
        </div>
      )}
      {data && (
        <>
          <p className="hu-ev-legend" aria-label="终局类别">
            {labels.map((l, i) => (
              <span key={l}>
                <i style={{ background: colors[i] }} />
                {l}
              </span>
            ))}
          </p>
          <div className="ev-meta">
            <span aria-label="EV 构成查询口径">
              {data.runout
                ? "仅河牌 " +
                  (data.runout.cards ?? [data.runout.card]).join("、") +
                  " · " +
                  (data.runout.action
                    ? actionLabel(data.runout.action, sizeContext)
                    : "混合策略") +
                  " · 不含转牌终局"
                : data.conditional
                  ? "所选行动 · 已扣除新增投入"
                  : board.length === 5
                    ? "当前河牌 · 全部终局"
                    : "转牌及河牌 · 全部终局"}
            </span>
            {(data.runout || data.conditional) && <span>右栏为完整节点</span>}
            <span title="已访问节点数 / 节点预算">
              节点 {data.visitedNodes} / {data.limit}
            </span>
            {mode === "table" && (
              <span aria-live="polite">
                组合 {observed?.length ?? 0} / {data.rows.length}
              </span>
            )}
          </div>
          {data.referenceEv === "frozen-strategy-replay" && (
            <p>压缩解复算 · 明细含缓存 EV 差值</p>
          )}
          {mode === "matrix" ? (
            <div className="hu-ev-matrix" aria-label="终局概率矩阵">
              {handClasses.map(({ label }) => {
                const values = group(label);
                return (
                  <button
                    key={label}
                    type="button"
                    disabled={!values}
                    aria-label={"查看 " + label + " EV 构成"}
                    onClick={() => {
                      setHand(label);
                      setQuery("");
                      setExpanded(undefined);
                      setMode("table");
                    }}
                  >
                    {label}
                    {values &&
                      ink(
                        values,
                        labels
                          .map((l, i) => l + " " + asPct(values[i]))
                          .join("；"),
                      )}
                  </button>
                );
              })}
            </div>
          ) : (
            <table aria-label="真实终局 EV 构成">
              <thead>
                <tr>
                  <th>组合</th>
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
                        ? "到达该河牌权重"
                        : data.conditional
                          ? "行动到达权重"
                          : "当前范围占比"}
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
                    <button type="button" onClick={() => changeSort("ev")}>
                      总 EV（bb）
                    </button>
                  </th>
                  <th>终局概率</th>
                  <th>EV 贡献（bb）</th>
                </tr>
              </thead>
              <tbody>
                {observed?.length === 0 && (
                  <tr>
                    <td colSpan={5}>没有符合条件的手牌。</td>
                  </tr>
                )}
                {observed?.map((a) => (
                  <Fragment key={a.combo}>
                    <tr>
                      <td>
                        <button
                          type="button"
                          aria-label={"查看 " + a.combo}
                          onClick={() => onInspect(a.combo)}
                          disabled={a.coverage !== "available"}
                        >
                          <ComboCards combo={a.combo} />
                        </button>
                      </td>
                      <td>
                        {weight(a.combo) === null
                          ? "—"
                          : reachPct(weight(a.combo)!)}
                      </td>
                      {a.coverage === "zero-reach" ? (
                        <td colSpan={3}>零到达 · 不可归因</td>
                      ) : (
                        <>
                          <td>{bb(a.totalEv * scale)}</td>
                          <td>
                            {ink(
                              a.probabilities,
                              labels
                                .map(
                                  (l, i) => l + " " + asPct(a.probabilities[i]),
                                )
                                .join("；"),
                            )}
                          </td>
                          <td>
                            {signs(a.contributions)}
                            <button
                              type="button"
                              aria-expanded={expanded === a.combo}
                              aria-label={"展开 " + a.combo + " 的归因数值"}
                              onClick={() =>
                                setExpanded(
                                  expanded === a.combo ? undefined : a.combo,
                                )
                              }
                            >
                              {expanded === a.combo ? "收起" : "明细"}
                            </button>
                          </td>
                        </>
                      )}
                    </tr>
                    {expanded === a.combo && a.coverage === "available" && (
                      <tr>
                        <td colSpan={5}>
                          {a.cachedNodeEv !== undefined && (
                            <p aria-label="固定策略与量化缓存 EV 对照">
                              固定策略复算 {(a.nodeEv * scale).toFixed(6)} bb；
                              量化缓存 {(a.cachedNodeEv * scale).toFixed(6)}{" "}
                              bb； 差值{" "}
                              {((a.nodeEv - a.cachedNodeEv) * scale).toFixed(6)}{" "}
                              bb
                            </p>
                          )}
                          <table
                            className="hu-ev-exact"
                            aria-label={"归因数值 " + a.combo}
                          >
                            <thead>
                              <tr>
                                <th>终局类别</th>
                                <th>发生概率</th>
                                <th>EV 贡献（bb）</th>
                              </tr>
                            </thead>
                            <tbody>
                              {labels.map((label, i) => (
                                <tr key={label}>
                                  <th scope="row">
                                    <i
                                      className="ev-key"
                                      style={{ background: colors[i] }}
                                    />
                                    {label}
                                  </th>
                                  <td>{asPct(a.probabilities[i])}</td>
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
