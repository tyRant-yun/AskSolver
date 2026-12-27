import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Proposal } from "../../../contracts/research-agent";
import type { LineNote } from "../../../contracts/research-study-note";
import { handClass } from "../../../contracts/research-matrix";
import { useProductLocale } from "../../i18n/product-locale";
import { CardText } from "./AgentCards";
import { AgentProposal } from "./AgentProposal";
import {
  readUnderbluff,
  previewUnderbluff,
  locate,
  confirmAgent,
  rejectAgent,
  type Display,
} from "./agent-client";
import { sameFocus } from "./agent-recovery";
import type { Focus } from "./research-focus";
import { observationWindow, type CoachTask } from "./coach-paired";
import {
  canStartAtRoot,
  defaultSelection,
  suggestedCuts,
  pressureChange,
  menu,
  type LineStudy,
  type LineOptions,
  type StudyPoint,
  type LinePreview,
} from "./coach-underbluff";
import { agentActionLabel as action } from "./agent-action-label";
import { resultFrequency as pct } from "./coach-display";
import "./coach-adjustment.css";

type Street = "turn" | "river";
const seat = (s: 0 | 1) => (s ? "IP" : "OOP");
const board = (p: StudyPoint) => p.proof.identity.board;
const release = (id: string) => void rejectAgent(id).catch(() => {});
type Ticket = { request: LinePreview; card: Proposal };
type Note = LineNote;
type Props = {
  active: boolean;
  anchor: Focus;
  focus: Focus | null;
  display: Display;
  initial?: Note;
  goal: string;
  close: () => void;
  freeze: (value: boolean) => void;
  record: (note: Note, task: CoachTask, answer: string) => void;
};

function HandFilter({
  selected,
  disabled,
  apply,
}: {
  selected?: string;
  disabled: boolean;
  apply: (h?: string) => void;
}) {
  const en = useProductLocale().locale === "en";
  const [value, change] = useState(selected ?? "");
  const normalized =
    value.slice(0, 2).toUpperCase() + value.slice(2).toLowerCase();
  return (
    <form
      className="rl-tutor-row"
      onSubmit={(e) => {
        e.preventDefault();
        apply(normalized || undefined);
      }}
    >
      <input
        maxLength={3}
        size={4}
        value={value}
        disabled={disabled}
        onChange={(e) => change(e.target.value)}
        aria-label={en ? "Hand class" : "牌类"}
        placeholder="AQs"
      />
      <button
        type="submit"
        disabled={disabled || !handClass.safeParse(normalized).success}
      >
        {en ? "Use class" : "指定牌类"}
      </button>
      {selected && (
        <button type="button" disabled={disabled} onClick={() => apply()}>
          {en ? "Back to high cards" : "改回高牌"}
        </button>
      )}
    </form>
  );
}
function CardGroup({
  line,
  street,
  reduction,
  selected,
  disabled,
  pick,
  choose,
  open,
}: {
  line: LineStudy;
  street: Street;
  reduction: number;
  selected: string[];
  disabled: boolean;
  pick: (combos: string[]) => void;
  choose: (o: LineOptions) => void;
  open: (p: StudyPoint, combo?: string) => void;
}) {
  const en = useProductLocale().locale === "en",
    t = (a: string, b: string) => (en ? b : a);
  const p = line[street],
    turn = street === "turn",
    name = turn ? t("转牌", "Turn") : t("河牌", "River");
  const o = line.options,
    hand = turn ? o.turnHand : o.riverHand,
    actionIndex = menu(p).indexOf(p.action);
  const deals = line.deals[street],
    card = board(p).at(-1)!,
    bets = menu(p).filter((a) => a.startsWith("bet-to:"));
  const prob = deals.find((c) => c.card === card)?.probability;
  const before = p.rangeFrequency,
    loss = pressureChange(p, selected, reduction);
  return (
    <section data-line-street={street} className="rl-line-point">
      <div className="rl-tutor-row">
        <strong>
          {name} · <CardText text={board(p).join(" ")} />
        </strong>
        {deals.length > 0 && (
          <select
            aria-label={name}
            disabled={disabled}
            value={card}
            onChange={(e) =>
              choose(
                turn
                  ? {
                      ...o,
                      turn: e.target.value,
                      river: undefined,
                      turnAction: undefined,
                      riverAction: undefined,
                    }
                  : { ...o, river: e.target.value, riverAction: undefined },
              )
            }
          >
            {deals.map((d) => (
              <option key={d.card} value={d.card}>
                {d.card} · {pct(d.probability)}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="rl-tutor-row">
        <span>
          {t("底池", "Pot")} {p.potBb} bb · {seat(o.opponent)}
        </span>
        {bets.length > 1 ? (
          <select
            value={p.action}
            aria-label={name + " " + t("下注", "Bet")}
            disabled={disabled}
            onChange={(e) =>
              choose(
                turn
                  ? { ...o, turnAction: e.target.value, riverAction: undefined }
                  : { ...o, riverAction: e.target.value },
              )
            }
          >
            {bets.map((a) => (
              <option key={a} value={a}>
                {action(a)}
              </option>
            ))}
          </select>
        ) : (
          <b>{action(p.action)}</b>
        )}
      </div>
      <div className="rl-line-estimate">
        <span>
          {t("原档", "Study")} {pct(before)}
        </span>{" "}
        →{" "}
        <b>
          {t("按原权重", "Same weights")} {pct(Math.max(0, before - loss))}
        </b>
        <span>{Number((-100 * loss).toFixed(4))} pp</span>
      </div>
      <details open={!!hand || !p.rows.length}>
        <summary>
          {hand ?? t("高牌", "High cards")} · {t("选中", "Selected")}{" "}
          {selected.length} / {p.rows.length} ·{" "}
          {t("组内有权重", "Reached in group")} {p.positive}
        </summary>
        <HandFilter
          selected={hand}
          disabled={disabled}
          apply={(v) =>
            choose(turn ? { ...o, turnHand: v } : { ...o, riverHand: v })
          }
        />
        {p.rows.length ? (
          <div className="rl-tutor-row">
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                pick(
                  selected.length === p.rows.length
                    ? []
                    : p.rows.map((r) => r.combo),
                )
              }
            >
              {selected.length === p.rows.length
                ? t("清空选择", "Clear")
                : t("选中所列组合", "Pick listed hands")}
            </button>
            <small>{t("单手下注频率", "Hand bet frequency")}</small>
          </div>
        ) : (
          <small>
            {t(
              "没有可调整的有权重下注。换一张牌或指定牌类。",
              "No reached bet here. Change the card or specify a class.",
            )}
          </small>
        )}
        {p.rows.map((row) => (
          <div className="rl-line-hand" key={row.combo}>
            <label>
              <input
                type="checkbox"
                checked={selected.includes(row.combo)}
                disabled={disabled}
                onChange={(e) =>
                  pick(
                    e.target.checked
                      ? [...selected, row.combo]
                      : selected.filter((c) => c !== row.combo),
                  )
                }
              />
              <CardText text={row.combo} />
            </label>
            <span>
              {pct(row.strategy[actionIndex])} →{" "}
              {pct(
                row.strategy[actionIndex] *
                  (selected.includes(row.combo) ? 1 - reduction / 100 : 1),
              )}
            </span>
            <button
              type="button"
              disabled={disabled}
              onClick={() => open(p, row.combo)}
            >
              {t("原手牌", "Hand")} ↗
            </button>
          </div>
        ))}
      </details>
      <details>
        <summary>
          {t("来源与范围", "Source & range")} ·{" "}
          {t("绝对到达", "Absolute reach")} {pct(p.reach)}
        </summary>
        <div>
          {JSON.stringify(p.path)} · {t("范围占比", "Group share")}{" "}
          {pct(p.candidateMass / p.rangeMass)}
          {prob != null && (
            <>
              {" "}
              · {t("发牌概率", "Deal")} {pct(prob)}
            </>
          )}
        </div>
        <div>
          {t("原档质量", "Source quality")} · {p.proof.sourceQuality} ·{" "}
          {t("覆盖", "Coverage")} {p.proof.projection}
        </div>
        <div>
          {t("联合权重", "Joint mass")} ·{" "}
          {Number(p.candidateMass.toPrecision(5))} /{" "}
          {Number(p.rangeMass.toPrecision(5))}
        </div>
        <small>{p.proof.querySha256}</small>
        <button type="button" disabled={disabled} onClick={() => open(p)}>
          {t("查看原节点", "Open original node")} ↗
        </button>
      </details>
    </section>
  );
}
export function CoachAdjustment({
  active,
  anchor,
  focus,
  display,
  initial,
  goal,
  close,
  freeze,
  record,
}: Props) {
  const en = useProductLocale().locale === "en",
    t = (a: string, b: string) => (en ? b : a);
  const [line, setLine] = useState<LineStudy>();
  const [options, setOptions] = useState<LineOptions>(
    () => initial?.options ?? { opponent: anchor.seat ? 0 : 1 },
  );
  const [choice, setChoice] = useState<Note["choice"]>({ turn: [], river: [] });
  const suggestion = initial ? undefined : suggestedCuts(goal);
  const [reduction, change] = useState(
    initial?.reduction ?? suggestion?.degree ?? 30,
  );
  const [contrast, setContrast] = useState<Note["contrast"]>(() =>
    initial ? initial.contrast : suggestion?.contrast,
  );
  const [fromStudyRoot, startAtRoot] = useState(!!initial?.fromStudyRoot);
  const [ticket, setTicket] = useState<Ticket>();
  const [phase, working] = useState<
    "read" | "preview" | "submit" | "locate" | null
  >("read");
  const [error, report] = useState("");
  const session = useRef(crypto.randomUUID()),
    pending = useRef<AbortController | null>(null);
  const held = useRef<Ticket | null>(null),
    submitting = useRef(false),
    alive = useRef(true);
  const scroll = useRef<HTMLDivElement>(null);
  const changed = !sameFocus(anchor, focus);
  function newScope() {
    return {
      turn: crypto.randomUUID(),
      attempt: crypto.randomUUID(),
      conversation: session.current,
      focus: anchor,
    };
  }
  function drop() {
    if (held.current) release(held.current.card.id);
    held.current = null;
    setTicket(undefined);
  }
  function stop() {
    if (submitting.current) return;
    pending.current?.abort();
    pending.current = null;
    working(null);
    drop();
  }
  function fail(e: unknown) {
    report(
      e instanceof Error && e.name !== "ZodError"
        ? e.message
        : t(
            "请核对原档、路径与计算能力。",
            "Recheck the study, line and available computation.",
          ),
    );
  }
  async function read(o: LineOptions, saved?: Note) {
    if (submitting.current || !sameFocus(display.current(), anchor)) return;
    stop();
    report("");
    setOptions(o);
    working("read");
    setLine(undefined);
    const c = new AbortController();
    pending.current = c;
    try {
      const l = await readUnderbluff(
        { action: "underbluff-read", scope: newScope(), options: o },
        c.signal,
      );
      if (c.signal.aborted || !sameFocus(display.current(), anchor)) return;
      if (
        saved &&
        (l.receipt !== saved.receipt ||
          (saved.fromStudyRoot && !canStartAtRoot(l)))
      )
        throw Error(
          t(
            "原档或读数已变化。旧选择已作废，请重新读取。",
            "Study or readings changed. Read again to make a fresh selection.",
          ),
        );
      if (!canStartAtRoot(l)) startAtRoot(false);
      setLine(l);
      setChoice(saved?.choice ?? defaultSelection(l));
    } catch (e) {
      if (!c.signal.aborted) fail(e);
    } finally {
      if (c === pending.current) {
        pending.current = null;
        working(null);
      }
    }
  }
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      pending.current?.abort();
      if (!submitting.current && held.current) release(held.current.card.id);
    };
  }, []);
  useEffect(() => {
    void read(options, initial);
  }, []);
  useLayoutEffect(() => {
    if (changed && phase !== "locate" && !submitting.current) stop();
  }, [changed]);
  useLayoutEffect(() => {
    if (ticket) scroll.current?.scrollTo({ top: scroll.current.scrollHeight });
  }, [ticket]);
  async function preview() {
    if (!line || phase || !sameFocus(display.current(), anchor)) return;
    drop();
    working("preview");
    report("");
    const c = new AbortController();
    pending.current = c;
    const request: LinePreview = {
      action: "underbluff-preview",
      receipt: line.receipt,
      scope: newScope(),
      options,
      choice,
      reduction,
      ...(fromStudyRoot && { fromStudyRoot: true as const }),
      ...(contrast && { contrast }),
    };
    try {
      const card = await previewUnderbluff(line, request, c.signal);
      if (c.signal.aborted || !sameFocus(display.current(), anchor)) {
        release(card.id);
        return;
      }
      held.current = { card, request };
      setTicket(held.current);
    } catch (e) {
      if (!c.signal.aborted) fail(e);
    } finally {
      if (c === pending.current) {
        pending.current = null;
        working(null);
      }
    }
  }
  async function accept() {
    if (
      !ticket ||
      ticket !== held.current ||
      submitting.current ||
      phase ||
      !line ||
      !sameFocus(display.current(), anchor)
    )
      return;
    working("submit");
    report("");
    submitting.current = true;
    freeze(true);
    try {
      const task = await confirmAgent(
        ticket.card.id,
        false,
        ticket.request.scope,
      );
      held.current = null;
      if (!alive.current) return;
      const note: Note = {
        version: line.version,
        focus: anchor,
        options: ticket.request.options,
        choice: ticket.request.choice,
        ...(ticket.request.contrast && { contrast: ticket.request.contrast }),
        ...(ticket.request.fromStudyRoot && { fromStudyRoot: true }),
        receipt: ticket.request.receipt,
        reduction: ticket.request.reduction,
      };
      const summary = [line.turn, line.river]
        .map(
          (p, i) =>
            board(p).join(" ") +
            " · " +
            action(p.action) +
            " · " +
            (i ? choice.river : choice.turn).join(" "),
        )
        .join("\n");
      record(
        note,
        task,
        seat(options.opponent) +
          " · " +
          t("所选组合的下注频率相对减少 ", "bet frequency reduced by ") +
          reduction +
          "%" +
          (contrast ? " / " + contrast.peer + "%" : "") +
          t("，移至过牌。", " for these combos. Moved to check.") +
          "\n" +
          observationWindow(note.fromStudyRoot ? [] : line.turn.path, t) +
          "\n" +
          summary +
          "\n" +
          (contrast
            ? t(
                "同一原档下按等权比较两档，各自取最佳回应。原档不变。",
                "Two equally weighted opponent scenarios, each with a best response. Source unchanged.",
              )
            : t(
                "只比较两套固定对手的最佳回应，原档保持不变。",
                "Compare best responses to two fixed opponents. Original study unchanged.",
              )),
      );
    } catch (e) {
      if (alive.current) {
        fail(e);
        working(null);
      }
    } finally {
      submitting.current = false;
      freeze(false);
    }
  }
  async function open(p: StudyPoint, combo?: string) {
    if (phase || changed) return;
    stop();
    report("");
    working("locate");
    const c = new AbortController();
    pending.current = c;
    try {
      await locate(
        {
          studyId: anchor.studyId,
          path: p.path,
          panel: "strategy",
          seat: options.opponent,
          combo,
        },
        display,
        c.signal,
        board(p),
      );
      if (!c.signal.aborted) close();
    } catch (e) {
      if (!c.signal.aborted) fail(e);
    } finally {
      if (c === pending.current) {
        pending.current = null;
        working(null);
      }
    }
  }
  const label =
    phase === "read"
      ? t("核对节点与两街的候选组合…", "Checking the line and candidates…")
      : phase === "preview"
        ? t("重读原档并预检 CPU 预算…", "Verifying source and CPU budget…")
        : phase === "submit"
          ? t("提交已确认的两组回应…", "Submitting the approved pair…")
          : phase === "locate"
            ? t("定位原档…", "Opening source…")
            : "";
  const disabled = !!phase || changed;
  return (
    <div
      hidden={!active}
      className="rl-tutor-thread rl-study-adjust"
      data-coach-adjust
    >
      <div className="rl-tutor-session rl-tutor-row">
        <button type="button" onClick={close} disabled={phase === "submit"}>
          ‹ {t("对话", "Chat")}
        </button>
        <b>{t("转河少诈唬", "Turn & river underbluff")}</b>
        <span>{t("仅本机", "Local only")}</span>
      </div>
      <div className="rl-tutor-context">
        <div className="rl-tutor-row">
          <span>
            {t("原档", "Study")} · {anchor.studyId.slice(0, 10)}
          </span>
          <label>
            {t("对手", "Opponent")}{" "}
            <select
              data-opponent
              value={options.opponent}
              disabled={disabled}
              onChange={(e) =>
                void read({ opponent: e.target.value === "1" ? 1 : 0 })
              }
            >
              <option value="1">IP</option>
              <option value="0">OOP</option>
            </select>
          </label>
        </div>
      </div>
      <div className="rl-tutor-scroll" ref={scroll}>
        <p className="rl-study-goal">{goal}</p>
        {changed ? (
          <p role="alert">
            {t(
              "已切换节点，旧预检已作废。请从当前节点重新进入。",
              "Position changed. Preview discarded. Reopen from the current node.",
            )}
          </p>
        ) : (
          <>
            <small>
              {t(
                "从转牌首个行动开始，研究同一席下注、对手跟注后再到河牌下注。默认展示一条可走的线，可改牌和尺度。",
                "Follow a turn bet and call, then a river bet from the same player. Check the suggested line, cards and sizes.",
              )}
            </small>
            {line && (
              <>
                {!suggestion && !initial && (
                  <small data-default-cut>
                    {t(
                      "减幅默认从 30% 开始，请按意图调整。",
                      "Starting at 30% by default. Set your intended cut.",
                    )}
                  </small>
                )}
                <div className="rl-study-adjustment">
                  <label htmlFor="rl-coach-adjust-amount">
                    {t("所选组合的下注频率减少", "Relative bet reduction")}{" "}
                    <b>{reduction}%</b>
                  </label>
                  <input
                    id="rl-coach-adjust-amount"
                    value={reduction}
                    min={0}
                    max={80}
                    step={1}
                    type="range"
                    disabled={disabled}
                    onChange={(e) => {
                      drop();
                      report("");
                      change(e.target.valueAsNumber);
                    }}
                  />
                  <small>
                    {t(
                      "只把所选下注移到过牌。高牌未必是诈唬，每街最多列 12 个样本，请核对勾选。",
                      "Only move selected bets to checks. High cards need not be bluffs. Review up to 12 samples per street.",
                    )}
                  </small>
                </div>
                {canStartAtRoot(line) && !contrast && (
                  <div className="rl-study-adjustment">
                    <label>
                      <input
                        type="checkbox"
                        data-from-study-root
                        checked={fromStudyRoot}
                        disabled={disabled}
                        onChange={(e) => {
                          drop();
                          report("");
                          startAtRoot(e.target.checked);
                        }}
                      />
                      {t("从原档起点比较", "Compare from study start")}
                    </label>
                    <small>
                      {fromStudyRoot
                        ? t(
                            "包含转牌的首个决定。两处下注假设不变，到达率和收益可能改变。",
                            "Includes the first turn decision. The same two bet changes can yield different reach and payoffs.",
                          )
                        : t(
                            "目前从转牌过牌后开始。勾选可让回应方重新决定第一步。",
                            "Currently starts after the turn check. Select to give the responder the first decision.",
                          )}
                    </small>
                  </div>
                )}
                {(line.opponentProtocol || contrast) && (
                  <div data-compare-setup className="rl-study-adjustment">
                    <label>
                      <input
                        type="checkbox"
                        data-pair-run
                        checked={!!contrast}
                        disabled={disabled}
                        onChange={(e) => {
                          drop();
                          report("");
                          if (e.target.checked) startAtRoot(false);
                          setContrast(
                            e.target.checked
                              ? {
                                  peer: reduction === 60 ? 30 : 60,
                                  observe: "turn",
                                }
                              : undefined,
                          );
                        }}
                      />
                      {t("一次比较两档", "Compare two reductions in one run")}
                    </label>
                    {contrast && canStartAtRoot(line) && (
                      <small>
                        {t(
                          "两档对照均从转牌过牌后开始。",
                          "Both cuts are compared after the turn check.",
                        )}
                      </small>
                    )}
                    {contrast &&
                      (line.opponentProtocol ? (
                        <>
                          <label htmlFor="rl-second-dial">
                            {t("第二档", "Second cut")} <b>{contrast.peer}%</b>
                          </label>
                          <input
                            type="range"
                            id="rl-second-dial"
                            min={1}
                            max={80}
                            step={1}
                            value={contrast.peer}
                            disabled={disabled}
                            onChange={(e) => {
                              drop();
                              report("");
                              setContrast({
                                ...contrast,
                                peer: e.target.valueAsNumber,
                              });
                            }}
                          />
                          <div className="rl-tutor-row">
                            <span>{t("观察回应", "Observe play")}</span>
                            {(["turn", "river"] as const).map((street) => (
                              <button
                                type="button"
                                key={street}
                                data-observe-street={street}
                                aria-pressed={contrast.observe === street}
                                disabled={disabled}
                                onClick={() => {
                                  drop();
                                  report("");
                                  setContrast({ ...contrast, observe: street });
                                }}
                              >
                                {street === "turn"
                                  ? t("转牌", "Turn")
                                  : t("河牌", "River")}
                              </button>
                            ))}
                          </div>
                          <small>
                            {t(
                              "两档均改动两街的相同组合，各占一半。下方逐手预览按第一档展示。观察街决定哪一次回应保留逐手读数。",
                              "Both cuts apply to the same selected hands on both streets, with equal scenario weights. Previews below show the first cut. Select one street for detailed responses.",
                            )}
                          </small>
                          {contrast.peer === reduction && (
                            <small role="status">
                              {t(
                                "请选两个不同的减幅。",
                                "Choose two different cuts.",
                              )}
                            </small>
                          )}
                        </>
                      ) : (
                        <small role="status">
                          {t(
                            "当前引擎不支持一次比较两档。取消勾选后可以分两次预检，分别确认再对照。",
                            "This engine cannot run both at once. Uncheck to preview and approve the two experiments separately.",
                          )}
                        </small>
                      ))}
                  </div>
                )}
                {(["turn", "river"] as const).map((street) => (
                  <CardGroup
                    key={street}
                    line={line}
                    street={street}
                    reduction={reduction}
                    selected={choice[street]}
                    disabled={disabled}
                    pick={(rows) => {
                      drop();
                      report("");
                      setChoice({ ...choice, [street]: rows });
                    }}
                    choose={(o) => void read(o)}
                    open={(p, combo) => void open(p, combo)}
                  />
                ))}
                <small>
                  {t(
                    "以上按原档联合权重估算，不含到达变化。实际跟注和 EV 以计算回执为准。",
                    "Estimates keep original joint weights. See the computed result for reached calls and EV.",
                  )}
                </small>
                <details>
                  <summary>{t("核对研究指纹", "Verify source")}</summary>
                  <p>{anchor.studyId}</p>
                  <p>{line.policySha256}</p>
                  <p>{line.receipt}</p>
                </details>
                {!line.paired && (
                  <p role="status">
                    {t(
                      "本档或当前环境没有已核实的配对能力。可查看原读数。",
                      "No verified paired computation for this source. Readings remain available.",
                    )}
                  </p>
                )}
                {ticket && (
                  <AgentProposal
                    key={ticket.card.id}
                    proposal={ticket.card}
                    revising={false}
                    onPreview={async () => {
                      throw Error(t("请重新预检。", "Preview again."));
                    }}
                    decision={
                      phase === "submit" ? { type: "submitting" } : undefined
                    }
                    accept={() => void accept()}
                    reject={drop}
                    canAsk={false}
                    explain={() => {}}
                    onUpdate={() => {}}
                  />
                )}
              </>
            )}
          </>
        )}
      </div>
      <div className="rl-tutor-compose">
        {error && <div role="alert">{error}</div>}
        <div className="rl-tutor-row">
          {label ? (
            <>
              <span role="status">{label}</span>
              {phase !== "submit" && (
                <button type="button" onClick={stop}>
                  {t("停止", "Stop")}
                </button>
              )}
            </>
          ) : changed ? (
            <button onClick={close}>{t("返回", "Back")}</button>
          ) : !line ? (
            <button type="button" onClick={() => void read(options)}>
              {t("重新读取", "Read again")}
            </button>
          ) : ticket ? (
            <button type="button" onClick={drop}>
              {t("放弃预检，修改假设", "Discard preview and edit")}
            </button>
          ) : (
            <>
              <span>
                {t("转 / 河", "Turn / river")} · {choice.turn.length} /{" "}
                {choice.river.length} {t("手", "hands")}
              </span>
              <button
                type="button"
                className="rl-tutor-primary"
                data-line-preview
                disabled={
                  !choice.turn.length ||
                  !choice.river.length ||
                  !reduction ||
                  (!!contrast &&
                    (!line.opponentProtocol || contrast.peer === reduction)) ||
                  !line.paired
                }
                onClick={() => void preview()}
              >
                {contrast
                  ? t("预检两档", "Preview both")
                  : t("预检两街调整", "Preview adjustments")}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
