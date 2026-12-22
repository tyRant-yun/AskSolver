import { useState, useEffect } from "react";
import { call } from "./CompactTrial";
type Deal = {
  card: string;
  probability: number | null;
  ev: (number | null)[];
  eq: (number | null)[];
  actions: string[];
  frequencies: (number | null)[] | null;
};
type Result = {
  cards?: Deal[];
  parts?: {
    action: number;
    ev: number;
    probability: number;
    outcome: "fold" | "showdown" | "opponentFold";
  }[];
  totalEv: number;
  nodeEv: number;
};
const pct = (v: number | null) =>
  v == null ? "—" : (v * 100).toFixed(2) + "%";
const bb = (v: number | null) => (v == null ? "—" : v.toFixed(3));
function move(action: string) {
  const [kind, size] = action.split(":");
  return (
    (
      {
        check: "过牌",
        fold: "弃牌",
        call: "跟注",
        "bet-to": "下注至",
        "raise-to": "加注至",
      } as Record<string, string>
    )[kind] + (size ? " " + Number(size) / 100 + " bb" : "")
  );
}
const outcome = {
  fold: ["本方弃牌", "#6995d4"],
  opponentFold: ["对手弃牌", "#ed7956"],
  showdown: ["摊牌", "#109786"],
};
type Props = {
  focused?: string;
  inspect?: (combo: string) => void;
  id: string;
  path: (string | number)[];
  seat: number;
  combos: string[];
  actions: string[];
  deal?: (card: string) => void;
};
export function CompactReport({
  id,
  path,
  seat,
  combos,
  actions,
  deal,
  focused,
  inspect,
}: Props) {
  const [combo, choose] = useState(
      combos.find(
        (c) => c === focused || c.slice(2) + c.slice(0, 2) === focused,
      ) ?? combos[0],
    ),
    [result, set] = useState<Result>(),
    [error, note] = useState("");
  const query = JSON.stringify({ key: id.slice(6), path, seat, combo });
  const op = deal ? "report" : "parts";
  useEffect(() => {
    if (!combo && op === "parts") return;
    let live = true;
    set(undefined);
    note("");
    const t = setTimeout(() => {
      call(op, JSON.parse(query))
        .then((r) => {
          if (live) set(r);
        })
        .catch((e) => {
          if (live) note(String(e));
        });
    }, 120);
    return () => {
      clearTimeout(t);
      live = false;
    };
  }, [query, op, combo]);
  if (!combo && !deal)
    return <div className="hu-empty">当前范围无可达组合</div>;
  return (
    <section className="cs-analysis">
      <div className="cs-row">
        <strong>
          {deal
            ? "下一张公共牌 · " + (result?.cards?.length ?? "…") + " 张"
            : (seat ? "IP" : "OOP") + " · 组合 EV 构成"}
        </strong>
        {!deal && (
          <select
            aria-label="选择归因组合"
            value={combo}
            onChange={(e) => {
              choose(e.target.value);
              inspect?.(e.target.value);
            }}
          >
            {combos.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        )}
        {result?.parts && (
          <b>
            总贡献 {bb(result.totalEv)} bb　节点 EV {bb(result.nodeEv)} bb
          </b>
        )}
      </div>
      {!result && <p role="status">{error || "读取研究档…"}</p>}
      {result?.cards && deal && (
        <table>
          <thead>
            <tr>
              {[
                "发牌",
                "概率",
                "OOP EV · bb",
                "IP EV · bb",
                "OOP EQ",
                "IP EQ",
                "行动频率",
              ].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.cards.map((c) => (
              <tr key={c.card}>
                <td>
                  <button onClick={() => deal(c.card)}>{c.card}</button>
                </td>
                <td>{pct(c.probability)}</td>
                {c.ev.map((v, i) => (
                  <td key={i}>{bb(v)}</td>
                ))}
                {c.eq.map((v, i) => (
                  <td key={i}>{pct(v)}</td>
                ))}
                <td>
                  {c.frequencies?.map((v, i) => (
                    <span key={i}>
                      {move(c.actions[i])} {pct(v)}　
                    </span>
                  )) ?? "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {result?.parts && (
        <table>
          <thead>
            <tr>
              <th>行动</th>
              <th>终局来源</th>
              <th>概率</th>
              <th>EV 贡献 · bb</th>
            </tr>
          </thead>
          <tbody>
            {result.parts
              .slice()
              .sort((a, b) => a.action - b.action)
              .map((r) => (
                <tr key={r.action + r.outcome}>
                  <td>{actions[r.action]}</td>
                  <td>
                    <i style={{ background: outcome[r.outcome][1] }} />
                    {outcome[r.outcome][0]}
                  </td>
                  <td>{pct(r.probability)}</td>
                  <td>{bb(r.ev)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
