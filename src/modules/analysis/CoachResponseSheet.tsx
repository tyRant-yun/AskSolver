import { useEffect, useRef, useState } from "react";
import {
  comparableNotes,
  type ResponseRequest,
  type ResponseSheet,
  type ResponseSide,
} from "../../../contracts/research-response-sheet";
import type { LineNote } from "../../../contracts/research-study-note";
import { observationWindow, type CoachTask } from "./coach-paired";
import { useProductLocale } from "../../i18n/product-locale";
import { handClasses } from "../study/domain";
import { comboHand } from "./workbench-data";
import { CardText } from "./AgentCards";
import { readResponses } from "./agent-client";
import { agentActionLabel } from "./agent-action-label";
import type { Turn } from "./agent-history";
import { resultFrequency as pct } from "./coach-display";
import "./coach-response-sheet.css";

type Open = (line: Pick<LineNote, "focus">, board: string[]) => void;
type Run = ResponseRequest["runs"][number];
type Row = ResponseSide["rows"][number];
type Street = ResponseRequest["street"];
function useText() {
  const en = useProductLocale().locale === "en";
  return (cn: string, us: string) => (en ? us : cn);
}
function bb(v: number | null) {
  if (v === null) return "—";
  return (v > 0 ? "+" : "") + Number(v.toPrecision(6));
}
function indexRows(side: ResponseSide) {
  const rows = new Map<string, Row>();
  const classes = new Map<string, { mass: number; used: number }>();
  for (const r of side.rows) {
    rows.set(r.combo, r);
    const hand = comboHand(r.combo),
      entry = classes.get(hand) ?? { mass: 0, used: 0 };
    entry.mass += r.mass;
    entry.used += r.mass * r.frequency;
    classes.set(hand, entry);
  }
  return {
    rows,
    frequency(hand: string) {
      const v = classes.get(hand);
      return v ? v.used / v.mass : null;
    },
  };
}
function matrixDelta(a: number | null, b: number | null) {
  return a === null || b === null ? null : b - a;
}
function movement(delta: number | null) {
  if (delta === null) return "—";
  if (delta === 0) return "0 pp";
  return (
    (delta > 0 ? "+" : "−") +
    (Math.abs(delta) < 1e-5
      ? "<0.001"
      : Number(Math.abs(delta * 100).toFixed(3))) +
    " pp"
  );
}

function ResponseMatrix({
  sheet: s,
  open,
  disabled,
}: {
  sheet: ResponseSheet;
  open: Open;
  disabled: boolean;
}) {
  const t = useText();
  const names = [
    t("原档", "Study"),
    t("基线", "Base"),
    ...s.runs.map((r) => r.reduction + "%"),
  ];
  const sides = [s.source, s.baseline, ...s.runs.map((r) => r.locked)];
  const groups = sides.map(indexRows);
  const [from, selectFrom] = useState(sides.length - 2);
  const [picked, pick] = useState("");
  const [physical, choose] = useState("");
  const last = groups.at(-1)!;
  const delta = (hand: string) =>
    matrixDelta(groups[from].frequency(hand), last.frequency(hand));
  const combos = [...new Set(groups.flatMap((g) => [...g.rows.keys()]))];
  const hand =
    picked ||
    combos
      .map(comboHand)
      .sort((a, b) => Math.abs(delta(b) ?? 0) - Math.abs(delta(a) ?? 0))[0];
  const matching = combos.filter((c) => comboHand(c) === hand);
  const combo = matching.includes(physical) ? physical : matching[0];
  const available = !!sides[from].reach && !!sides.at(-1)!.reach;
  return (
    <>
      <div className="rl-tutor-row">
        <label>
          {t("对比", "Compare")}{" "}
          <select
            value={from}
            onChange={(e) => selectFrom(+e.target.value)}
            data-compare-from
          >
            {names.slice(0, -1).map((name, i) => (
              <option value={i} key={name}>
                {name}
              </option>
            ))}
          </select>{" "}
          → {names.at(-1)}
        </label>
        <strong>
          {agentActionLabel(s.move)} ·{" "}
          {movement(
            matrixDelta(sides[from].frequency, sides.at(-1)!.frequency),
          )}
        </strong>
      </div>
      {!available && (
        <div role="status" data-absent-response>
          {t(
            "至少一侧未到达，不能比较。仍可查看原档。",
            "At least one side never gets here. Review the original instead.",
          )}
        </div>
      )}
      <table className="rl-coach-table" data-response-frequency>
        <thead>
          <tr>
            <th>{s.seat ? "IP" : "OOP"}</th>
            <th>{t("到达", "Reach")}</th>
            <th>{t("动作频率", "Action")}</th>
            <th>{hand ?? "—"}</th>
          </tr>
        </thead>
        <tbody>
          {sides.map((v, i) => (
            <tr key={names[i]}>
              <td>{names[i]}</td>
              <td>{pct(v.reach)}</td>
              <td>
                {v.frequency === null
                  ? t("未到达", "Not reached")
                  : pct(v.frequency)}
              </td>
              <td>{pct(groups[i].frequency(hand))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <small>
        {t(
          "各按自己的到达范围和阻断加权。蓝色为增加，橙色为减少。— 表示该侧没有可用读数。",
          "Weighted by each reached range after blockers. Blue increases, orange decreases. A dash means unavailable.",
        )}
      </small>
      <div className="rl-range-grid" data-response-matrix>
        {handClasses.map(({ label }) => {
          const change = delta(label);
          const live = groups.some((g) => g.frequency(label) !== null);
          const tip =
            label +
            " · " +
            pct(groups[from].frequency(label)) +
            " → " +
            pct(last.frequency(label)) +
            " · " +
            movement(change);
          const tone =
            change === null || Math.abs(change) < 1e-5
              ? undefined
              : change > 0
                ? "up"
                : "down";
          return (
            <button
              type="button"
              key={label}
              title={tip}
              aria-label={tip}
              data-change={tone}
              disabled={!live}
              aria-pressed={label === hand}
              onClick={() => pick(label)}
            >
              {label}
            </button>
          );
        })}
      </div>
      {combo && (
        <>
          <div className="rl-tutor-row">
            <b>
              {hand} · {movement(delta(hand))}
            </b>
            <label>
              {t("实体组合", "Combo")}{" "}
              <select value={combo} onChange={(e) => choose(e.target.value)}>
                {matching.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={disabled}
              data-response-origin
              onClick={() =>
                open(
                  {
                    focus: {
                      studyId: s.studyId,
                      path: s.path,
                      seat: s.seat,
                      panel: "strategy",
                      combo,
                    },
                  },
                  s.board,
                )
              }
            >
              {t("回原档", "View source")} ↗
            </button>
          </div>
          <table className="rl-coach-table" data-response-combo>
            <thead>
              <tr>
                <th>
                  <CardText text={combo} />
                </th>
                <th>{t("联合权重", "Joint mass")}</th>
                <th>{t("动作频率", "Action")}</th>
                <th>{t("动作 EV", "Action EV")} / bb</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g, i) => {
                const r = g.rows.get(combo);
                return (
                  <tr key={names[i]}>
                    <td>{names[i]}</td>
                    <td>{r ? Number(r.mass.toPrecision(5)) : "—"}</td>
                    <td>{pct(r?.frequency)}</td>
                    <td>{bb(r?.evBb ?? null)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}

function ref(task: CoachTask, note: LineNote): Run {
  return { jobId: task.jobId, note, evidence: task.paired?.evidenceSha256 };
}
function earlier(turns: Turn[], id: number, note: LineNote) {
  const others = new Map<number, Run>();
  for (const item of turns) {
    if (item.id === id) break;
    const d = item.decision,
      n = item.lineNote;
    if (
      d?.type === "job" &&
      d.task.status === "succeeded" &&
      !n?.contrast &&
      n &&
      comparableNotes(note, n)
    )
      others.set(n.reduction, ref(d.task, n));
  }
  return [...others.values()].reverse();
}
export function CoachResponseSheet({
  task,
  note,
  turns,
  id,
  open,
  disabled,
}: {
  task: CoachTask;
  note: LineNote;
  turns: Turn[];
  id: number;
  open: Open;
  disabled: boolean;
}) {
  const t = useText();
  const previous = earlier(turns, id, note);
  const [prior, choose] = useState(previous[0]?.jobId ?? "");
  const [sheet, setSheet] = useState<ResponseSheet>();
  const [busy, working] = useState(false);
  const [error, fail] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  function close() {
    pending.current?.abort();
    pending.current = null;
    setSheet(undefined);
    working(false);
    fail(false);
  }
  async function inspect(
    street: Street = "turn",
    move = "call",
    other = prior,
  ) {
    close();
    const c = new AbortController();
    pending.current = c;
    working(true);
    const runs = [ref(task, note)];
    const chosen = previous.find((p) => p.jobId === other);
    if (chosen) runs.unshift(chosen);
    try {
      const checked = await readResponses(
        {
          action: "response-sheet",
          runs,
          studyId: note.focus.studyId,
          street,
          move,
        },
        c.signal,
      );
      if (!c.signal.aborted) setSheet(checked);
    } catch {
      if (!c.signal.aborted) fail(true);
    } finally {
      if (!c.signal.aborted) {
        pending.current = null;
        working(false);
      }
    }
  }
  const shown = !!sheet || busy || error;
  return (
    <section className="rl-response-sheet">
      <div className="rl-tutor-row">
        <button
          type="button"
          data-show-responses
          disabled={disabled && !shown}
          aria-expanded={shown}
          onClick={() => (shown ? close() : void inspect())}
        >
          {busy
            ? t("停止读取", "Stop reading")
            : shown
              ? t("收起对照", "Close comparison")
              : prior
                ? t("比较两档与变化矩阵", "Compare scenarios and ranges")
                : t("查看回应变化矩阵", "View response matrix")}
        </button>
        {previous.length > 0 && (
          <label>
            {t("另选", "Compare with")}{" "}
            <select
              value={prior}
              disabled={busy}
              onChange={(e) => {
                const v = e.target.value;
                choose(v);
                if (shown) void inspect("turn", "call", v);
              }}
            >
              <option value="">{t("仅看本次", "This run only")}</option>
              {previous.map((v) => (
                <option key={v.jobId} value={v.jobId}>
                  {v.note.reduction}%
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {busy && (
        <small role="status">
          {t("正在核对本机回执…", "Checking local receipts…")}
        </small>
      )}
      {error && (
        <div role="alert">
          {t(
            "无法核对原档、两街假设或回执。可单独查看本次，或回原研究复查。",
            "Source, hypotheses or receipts could not be verified. Check this run alone or revisit the source.",
          )}
          <button type="button" onClick={() => void inspect()}>
            {t("重试", "Retry")}
          </button>
        </div>
      )}
      {sheet && (
        <>
          <strong>
            {t("相对基线的最佳回应收益", "Best response vs. baseline")} ·{" "}
            {sheet.seat ? "IP" : "OOP"} · {observationWindow(sheet.root, t)}
          </strong>
          <table className="rl-coach-table" data-comparison-ev>
            <thead>
              <tr>
                <th>{t("减少", "Cut")}</th>
                <th>{t("回应 EV", "BR EV")}</th>
                <th>{t("变化", "Δ EV")}</th>
                <th>{t("适应收益", "Adaptation")}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{t("基线", "Base")}</td>
                <td>{bb(sheet.baseBb)}</td>
                <td>—</td>
                <td>—</td>
              </tr>
              {sheet.runs.map((r) => (
                <tr key={r.jobId}>
                  <td>{r.reduction}%</td>
                  <td>{bb(r.evBb)}</td>
                  <td>{bb(r.deltaBb)}</td>
                  <td>{bb(r.adaptationBb)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <small>
            {t(
              "单位 bb，均从同一观察根算起。减少指所选组合的下注频率相对减少。变化比较不同对手的最佳回应，适应收益比较面对同一变化时改打法与沿用原档。各档不能相加。",
              "In bb from the same root. Cut is relative to the selected combos’ bet frequencies. Change compares best responses to different opponents. Adaptation compares responding and retaining your original strategy against the same changed opponent. Do not add scenarios.",
            )}
          </small>
          <div className="rl-tutor-row">
            {(["turn", "river"] as const).map((name, i) => (
              <button
                type="button"
                key={name}
                data-response-street={name}
                aria-pressed={sheet.board.length === i + 4}
                onClick={() => void inspect(name)}
              >
                {i ? t("河牌", "River") : t("转牌", "Turn")}
              </button>
            ))}
            <select
              aria-label={t("回应动作", "Response action")}
              data-response-move
              value={sheet.move}
              onChange={(e) =>
                void inspect(
                  sheet.board.length === 4 ? "turn" : "river",
                  e.target.value,
                )
              }
            >
              {sheet.menu.map((m) => (
                <option key={m} value={m}>
                  {agentActionLabel(m)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <CardText text={sheet.board.join(" ")} /> · {t("底池", "Pot")}{" "}
            {sheet.potCbb / 100} bb · {t("待跟", "To call")}{" "}
            {sheet.callCbb / 100} bb
          </div>
          <ResponseMatrix sheet={sheet} open={open} disabled={disabled} />
          <details>
            <summary>
              {t("对照来源 · 仅在本机读取", "Comparison sources · local only")}
            </summary>
            <div>
              {sheet.studyId} · {JSON.stringify(sheet.path)}
            </div>
            <div>
              {t("策略", "Policy")} {sheet.policy}
            </div>
            <div>Core {sheet.engineCommit}</div>
            {sheet.runs.map((r) => (
              <div key={r.jobId}>
                {r.reduction}% · {r.jobId} · {r.evidence}
              </div>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
