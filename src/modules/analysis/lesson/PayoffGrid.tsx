import { useState } from "react";
import { decimal, percent } from "../../../../contracts/research-lesson.ts";
import type { payoffGroups } from "./payoffs.ts";

const labels = { opponentFold: "对手弃牌", showdown: "摊牌", fold: "自己弃牌" };

export function PayoffGrid({ data }: { data: NonNullable<ReturnType<typeof payoffGroups>> }) {
  const [open, setOpen] = useState<string>();
  const { values } = data;
  const peak = Math.max(...values.map((v) => Math.abs(v.contribution))) || 1;
  return (
    <div className="rl-guided-readings rl-payoffs" role="group" aria-label="按结果拆分收益">
      <div className="rl-payoff-head">
        <span>结果</span>
        <span>发生率</span>
        <span>平均净收益</span>
        <span>EV 贡献</span>
      </div>
      {values.map((part) => {
        const loss = part.contribution < 0;
        const expanded = open === part.result;
        return (
          <button
            type="button"
            key={part.result}
            className="rl-guided-point"
            aria-expanded={expanded}
            onClick={() => setOpen(expanded ? undefined : part.result)}
          >
            <span>{labels[part.result]}</span>
            <span>{percent(part.rate / 100)}</span>
            <span>{part.net === undefined ? "—" : decimal(part.net)}</span>
            <b data-negative={loss || undefined}>{decimal(part.contribution, 4)}</b>
            <span className="rl-guided-track" aria-hidden>
              <i
                data-negative={loss || undefined}
                style={{ width: (100 * Math.abs(part.contribution)) / peak + "%" }}
              />
            </span>
            {expanded && (
              <span className="rl-guided-origin">
                <span>
                  {part.net === undefined
                    ? "该类结果概率过低，不展示条件均值。"
                    : "平均净收益 ≈ " +
                      decimal(part.contribution, 6) +
                      " bb ÷ " +
                      percent(part.rate / 100) +
                      " ≈ " +
                      decimal(part.net, 4) +
                      " bb"}
                </span>
                {part.rows.map((r) => (
                  <code key={r.reference}>
                    [{r.reference}] {r.operation} · {r.raw} bb ·{" "}
                    {r.detail?.kind === "payoff" ? r.detail.percent : null}%
                  </code>
                ))}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
