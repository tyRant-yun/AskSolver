import { useEffect, useRef, useState } from "react";
import type { Visual } from "../../../contracts/research-agent";
import { useProductLocale } from "../../i18n/product-locale";
import { locate, type Display } from "./agent-client";
import { agentActionLabel } from "./agent-action-label";
import { archiveNumber } from "./archive-display";
import { resultFrequency as frequency, formatProbability } from "./coach-display";
import { CardText } from "./AgentCards";
import "./coach-chance.css";

type Chance = Extract<Visual, { kind: "chance" }>;
type Deal = Chance["cards"][number];
// Missing action means a different child menu. Zero is a real frequency.
export function dealMetric(row: Deal, action: string) {
  if (!action) return row.probability;
  const i = row.actions?.indexOf(action) ?? -1;
  return i < 0 ? null : (row.frequencies?.[i] ?? null);
}

export function CoachChance({
  v,
  display,
  disabled,
  edit,
}: {
  v: Chance;
  display: Display;
  disabled: boolean;
  edit: (question: string) => void;
}) {
  const en = useProductLocale().locale === "en";
  const t = (zh: string, other: string) => (en ? other : zh);
  const [current, set] = useState("");
  const [action, choose] = useState("");
  const [byValue, sort] = useState(false);
  const [note, announce] = useState("");
  const [busy, pending] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const actions = [...new Set(v.cards.flatMap((r) => r.actions ?? []))];
  const selected =
    v.cards.find((r) => r.card === current) ??
    v.cards.find((r) => r.probability) ??
    v.cards[0];
  if (!selected) return null;
  const rows = byValue
    ? [...v.cards].sort(
        (a, b) => (dealMetric(b, action) ?? -1) - (dealMetric(a, action) ?? -1),
      )
    : v.cards;
  const details =
    selected.ev?.some((x) => x !== null) ||
    selected.eq?.some((x) => x !== null);
  const allowed = !!selected.probability && !disabled && !busy;
  const open = async () => {
    if (active.current || !allowed) return;
    const controller = (active.current = new AbortController());
    pending(true);
    announce("");
    try {
      await locate(
        {
          studyId: v.studyId,
          path: [...v.path, selected.card],
          panel: "strategy",
        },
        display,
        controller.signal,
        [...v.board, selected.card],
      );
      if (!controller.signal.aborted)
        announce(t("已核对并打开原节点。", "Opened the verified node."));
    } catch {
      if (!controller.signal.aborted)
        announce(
          t(
            "未核实原档或该牌后的行动节点。请重新读取。",
            "Could not verify the original decision. Refresh the report.",
          ),
        );
    } finally {
      active.current = null;
      if (!controller.signal.aborted) pending(false);
    }
  };
  return (
    <section data-coach-deals className="rl-coach-deals">
      <div className="rl-tutor-row">
        <label>
          {t("显示", "Show")}
          <select value={action} onChange={(e) => choose(e.target.value)}>
            <option value="">{t("出张概率", "Deal probability")}</option>
            {actions.map((a) => (
              <option key={a} value={a}>
                {agentActionLabel(a)} · {t("频率", "frequency")}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          aria-pressed={byValue}
          onClick={() => sort(!byValue)}
        >
          {byValue ? t("按牌序", "Card order") : t("从高到低", "Highest first")}
        </button>
      </div>
      <small>
        {action
          ? t(
              "该牌发出后，行动方采用所选动作的频率。横线表示动作或读数缺失。",
              "Actor frequency after each deal. A dash means no matching action or reading.",
            )
          : t(
              "按双方当前到达范围计算，已去除冲突组合。",
              "Conditional on both reached ranges after card removal.",
            )}
      </small>
      <div className="rl-chance-grid">
        {rows.map((row) => {
          const value = dealMetric(row, action);
          return (
            <button
              type="button"
              key={row.card}
              data-deal={row.card}
              aria-pressed={selected.card === row.card}
              disabled={busy}
              onClick={() => {
                set(row.card);
                announce("");
              }}
            >
              <CardText text={row.card} />
              <small>{frequency(value)}</small>
              {value != null && (
                <i style={{ width: Math.min(100, value * 100) + "%" }} />
              )}
            </button>
          );
        })}
      </div>
      <div className="rl-coach-read" aria-live="polite">
        <div className="rl-tutor-row">
          <b>
            <CardText text={selected.card} />
          </b>
          <span>
            {t("出张", "Deal")} {formatProbability(selected.probability)}
          </span>
        </div>
        {selected.actions?.map((a, i) => (
          <div key={a} className="rl-tutor-row">
            <span>{agentActionLabel(a)}</span>
            <b>{frequency(selected.frequencies?.[i])}</b>
          </div>
        ))}
        {details ? (
          [0, 1].map((s) => (
            <div className="rl-tutor-row" key={s}>
              <span>{s ? "IP" : "OOP"}</span>
              <span>EQ {frequency(selected.eq?.[s])}</span>
              <span>EV {archiveNumber(selected.ev?.[s], " bb", 5)}</span>
            </div>
          ))
        ) : (
          <small>
            {v.coverage === "physical-deals"
              ? t(
                  "当前仅有出张概率。",
                  "Only deal probabilities are available.",
                )
              : t(
                  "未读取分牌 EV 与权益。",
                  "Per-card EV and equity have not been read.",
                )}
          </small>
        )}
        <div className="rl-tutor-row">
          <button
            type="button"
            disabled={!allowed || selected.actions?.length === 0}
            onClick={() => void open()}
          >
            {busy
              ? t("定位中…", "Opening…")
              : t("查看下一节点", "Open next node")}
          </button>
          <button
            type="button"
            disabled={!allowed}
            onClick={() =>
              edit(
                t("请核对档案 ", "Check study ") +
                  v.studyId +
                  t(" 路径 ", " at ") +
                  JSON.stringify([...v.path, selected.card]) +
                  t(
                    " 的行动频率及依据。",
                    " and explain the action frequencies with evidence.",
                  ),
              )
            }
          >
            {t("追问这张牌", "Ask about this card")}
          </button>
        </div>
        {note && <small role="status">{note}</small>}
      </div>
    </section>
  );
}
