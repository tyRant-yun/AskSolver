import { AgentServiceNotice } from "./AgentServiceNotice";
import { aiUi } from "../../i18n/ai-messages";
import { useProductLocale } from "../../i18n/product-locale";
import { brandIcon } from "../../shared/brand";
import { useEffect, useRef, useState, useMemo } from "react";
import { useLocation } from "react-router-dom";
import { teachingFromRoute } from "./coach-source";
import type { z } from "zod";
import { agentConfig, agentEndpoint } from "../../../contracts/research-agent";
import { AgentProfiles, useAgentProfiles } from "./AgentProfiles";
import { useAssistantPosition } from "./use-assistant-position";
import {
  CoachAppearancePicker,
  CoachMark,
  coachTitles,
  useCoachAppearance,
} from "./CoachAppearance";
import { CardText } from "./AgentCards";
import type { Display } from "./agent-client";
import { AgentThread } from "./AgentThread";
import { tutorReply } from "../../../contracts/research-tutor";
import { agentActionLabel as lockAction } from "./agent-action-label";
import { archiveNumber, cardName } from "./archive-display";
import { resultEv, resultFrequency as frequency } from "./coach-display";
import { LocalContributions } from "./CoachContributions";
import { connectAnalysis } from "./client";
import type { Focus } from "./research-focus";
import "./research-bubble.css";

type Reply = z.infer<typeof tutorReply>;
type Facts = Extract<Reply, { ok: true }>["facts"];
import type { FocusIssue } from "./node-availability";
type Props = {
  issue: FocusIssue;
  focus: Focus | null;
  display: Display;
  sharing: boolean;
  toggle: () => void;
  notice: string;
};

async function query(focus: Focus, signal: AbortSignal): Promise<Reply> {
  try {
    const { token } = await connectAnalysis();
    signal.throwIfAborted();
    const response = await fetch("/api/research/tutor", {
      method: "POST",
      mode: "same-origin",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        "x-riverline-session": token,
      },
      body: JSON.stringify({ focus }),
      signal,
    });
    const reply = tutorReply.parse(await response.json());
    if (!response.ok && reply.ok) throw Error();
    return reply;
  } catch {
    return {
      ok: false,
      message: aiUi("无法读取研究服务的回复，请检查本机连接。"),
    };
  }
}

const panelNames = (): Record<string, string> => ({
  strategy: aiUi("策略"),
  ranges: aiUi("详情"),
  composition: aiUi("策略分组"),
  lineage: aiUi("行动线到达率"),
  report: aiUi("公共牌报告"),
  ev: aiUi("EV 构成"),
});
const player = (seat: 0 | 1) => (seat === 0 ? "OOP" : "IP");

const dockPreference = "riverline.assistant.mode.v1";
function initialDockPreference() {
  try {
    const value = localStorage.getItem(dockPreference);
    return value === "docked" ? true : value === "floating" ? false : undefined;
  } catch {
    return undefined;
  }
}

function hostActionLine(line:string[],locale:string){
  if(locale!=="en")return line.join(" → ");
  return line.map(x=>x.replace(/^发牌 /,"Deal ").replace(/ 过牌$/," check")
    .replace(/ 跟注$/," call").replace(/ 弃牌$/," fold")
    .replace(/ 下注到 /," bet to ").replace(/ 加注到 /," raise to ")).join(" → ");
}
function hostQuality(value:string,locale:string){
  if(locale!=="en")return value;
  return value.replace("精度未知","Accuracy unknown").replace("训练","training")
    .replace("存档已复核","archive verified").replace("物理复验","physically re-evaluated")
    .replace("已达目标","target met").replace("未达目标","target not met")
    .replace("受限误差","restricted error").replace("底池","of pot");
}
function previewValueNote(status: Facts["valueStatus"]) {
  switch (status) {
    case "deferred":
      return aiUi("本次预览未读取 EV 和 EQ。");
    case "stored-deferred":
      return aiUi("EV 和 EQ 已存档，本次预览未读取。");
    case "equity-ready":
      return aiUi("本次预览未读取 EV。");
  }
}

export function NodeFacts({ focus, facts }: { focus: Focus; facts: Facts }) {
  const { actor, combo, hand, valueStatus } = facts;
  const {locale}=useProductLocale();
  const available =
    !combo?.blocked && (combo?.jointMass ?? hand?.jointMass ?? 0) > 0;
  const selected = available && actor === focus.seat;
  const frequencies = combo ? combo.strategy : hand?.frequencies;
  const previewNote = available && combo && previewValueNote(valueStatus);
  const showActionEv = selected && combo && !previewNote;
  return (
    <div className="rl-tutor-facts">
      <div className="rl-tutor-row">
        <strong>
          <CardText text={facts.board.join("")} />
        </strong>
        <span>
          {aiUi("底池")} {archiveNumber(facts.potBb, " bb")}
        </span>
        {actor !== null && (
          <span>
            {player(actor)} {aiUi("行动")}
          </span>
        )}
      </div>
      <div>
        <CardText text={hostActionLine(facts.line,locale) || aiUi("根节点")} />
      </div>
      <div>
        {aiUi("查看")} {player(focus.seat)} ·{" "}
        {panelNames()[focus.panel] ?? focus.panel}{" "}
        <b>
          {focus.hand} <CardText text={focus.combo ?? ""} />
        </b>
      </div>
      {previewNote && (
        <div className="rl-tutor-muted">
          {previewNote} {aiUi("可在牌桌查看，或请助手核对当前组合。")}
        </div>
      )}
      {facts.actions.length > 0 && actor !== null && (
        <table aria-label={aiUi("当前节点策略")}>
          <thead>
            <tr>
              <th>{aiUi("动作")}</th>
              <th>
                {player(actor)} {aiUi("整体")}
              </th>
              {selected && (
                <th>
                  <CardText text={focus.combo ?? focus.hand ?? ""} />
                </th>
              )}
              {showActionEv && <th>EV (bb)</th>}
            </tr>
          </thead>
          <tbody>
            {facts.actions.map((action, i) => (
              <tr key={action}>
                <td>{lockAction(action)}</td>
                <td>{frequency(facts.frequencies?.[i])}</td>
                {selected && <td>{frequency(frequencies?.[i])}</td>}
                {showActionEv && <td>{resultEv(combo.actionEv?.[i])}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {combo && available && (!previewNote || valueStatus === "equity-ready") && (
        <div>
          {aiUi("组合权益")} {frequency(combo.eq)}
          {!previewNote && <> · EV {resultEv(combo.ev, undefined, " bb")}</>}
        </div>
      )}
      {combo && !available && (
        <div>
          {combo.blocked
            ? aiUi("该组合被公共牌阻断")
            : aiUi("该组合未到达当前节点")}
        </div>
      )}
      {!combo && focus.hand && !available && (
        <div>
          {hand ? aiUi("该牌类未到达当前节点") : aiUi("当前范围没有该牌类数据")}
        </div>
      )}
      {available && actor !== null && actor !== focus.seat && (
        <div>{aiUi("查看席未行动，仅显示行动席的整体策略。")}</div>
      )}
      {facts.contributionsAvailable&&<LocalContributions key={JSON.stringify([focus,facts.board])}
        focus={focus} board={facts.board} validCombo={selected&&!!combo&&!!focus.combo}/>}
      <div className="rl-tutor-muted">
        {aiUi("本机档案 ·")} {hostQuality(facts.quality,locale)} {!previewNote && aiUi("· — 表示无可用数据")}
      </div>
    </div>
  );
}

const toolbarPaths = {
  moveLeft: "M3 4v12m14-6H6m5-5-5 5 5 5",
  moveRight: "M17 4v12M3 10h11m-5-5 5 5-5 5",
  dockRight:
    "M3.5 3.5h13a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1Zm9.5 0v13",
  floating:
    "M6 6V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-2M3 7h11a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z",
  settings:
    "M7.61 4.23 8.7 3.89 8.61 2.12 11.39 2.12 11.3 3.89 12.39 4.23 13.4 4.76 14.59 3.45 16.55 5.41 15.24 6.6 15.77 7.61 16.11 8.7 17.88 8.61 17.88 11.39 16.11 11.3 15.77 12.39 15.24 13.4 16.55 14.59 14.59 16.55 13.4 15.24 12.39 15.77 11.3 16.11 11.39 17.88 8.61 17.88 8.7 16.11 7.61 15.77 6.6 15.24 5.41 16.55 3.45 14.59 4.76 13.4 4.23 12.39 3.89 11.3 2.12 11.39 2.12 8.61 3.89 8.7 4.23 7.61 4.76 6.6 3.45 5.41 5.41 3.45 6.6 4.76Z",
  back: "m8 4-6 6 6 6M2 10h15",
  minimize: "M4 10h12",
  close: "m5 5 10 10M15 5 5 15",
};
function AssistantIcon({ name }: { name: keyof typeof toolbarPaths }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-icon={name}
    >
      {name === "dockRight" && (
        <rect
          x="13"
          y="3.5"
          width="4.5"
          height="13"
          fill="currentColor"
          fillOpacity=".12"
          stroke="none"
        />
      )}
      <path d={toolbarPaths[name]} />
      {name === "settings" && <circle cx="10" cy="10" r="2.8" />}
    </svg>
  );
}

export function ResearchBubble({
  issue,
  focus,
  display,
  sharing,
  toggle,
  notice,
}: Props) {
  const { t,locale } = useProductLocale();
  const route=useLocation();
  const teaching=useMemo(()=>teachingFromRoute(route.state),[route]);
  const [open, setOpen] = useState(false);
  const [settings, configure] = useState(false);
  useEffect(()=>{
    if(teaching){setOpen(true); configure(false);}
  },[teaching]);
  const { appearance, selectAppearance } = useCoachAppearance();
  const profiles = useAgentProfiles();
  const { config } = profiles;
  const [preference, dock] = useState(initialDockPreference);
  // Decide once at open. Loading another node temporarily clears focus and
  // must never move the answer pane while the player is reading.
  const [besideStudy, setBesideStudy] = useState(false);
  const docked = preference ?? besideStudy;
  const layout = () => innerWidth < 1100 ? "narrow" : innerWidth < 1280 ? "floating" : "can-dock";
  const [availableLayout, setAvailableLayout] = useState(layout);
  useEffect(() => {
    const compact = matchMedia("(max-width: 1099px)");
    const wide = matchMedia("(min-width: 1280px)");
    const update = () => setAvailableLayout(layout());
    compact.addEventListener("change", update);
    wide.addEventListener("change", update);
    update();
    return () => {
      compact.removeEventListener("change", update);
      wide.removeEventListener("change", update);
    };
  }, []);
  const narrow = availableLayout === "narrow";
  const pinned = docked && availableLayout === "can-dock";
  const parsed = agentConfig.safeParse(config);
  const destination = parsed.success
    ? new URL(agentEndpoint(parsed.data)).host
    : "";
  const [confirming, setConfirming] = useState(false);
  const [snapshot, setSnapshot] = useState<{ focus: Focus; reply: Reply }>();
  const local = snapshot?.focus === focus ? snapshot.reply : undefined;
  const active = open && !settings;
  useEffect(() => {
    if (!active || !focus || local) return;
    const controller = new AbortController();
    void query(focus, controller.signal).then((reply) => {
      if (!controller.signal.aborted) setSnapshot({ focus, reply });
    });
    return () => controller.abort();
  }, [focus, active, local]);

  const { root, handle, moved, flip, moveTarget, gesture, reset } =
    useAssistantPosition(open, pinned);
  const moveLabel =
    moveTarget === "left"
      ? aiUi("将浮动窗口移到左侧")
      : aiUi("将浮动窗口移到右侧");
  const button = useRef<HTMLButtonElement>(null);
  const minimize = useRef<HTMLButtonElement>(null);
  const mark = (
    <img
      className="rl-coach-mark"
      src={brandIcon}
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  );
  function toggleDock() {
    const next = !docked;
    dock(next);
    try {
      localStorage.setItem(dockPreference, next ? "docked" : "floating");
    } catch {
      /* Layout mode remains available without storage. */
    }
  }
  function collapse() {
    setOpen(false);
    configure(false);
    requestAnimationFrame(() => button.current?.focus());
  }
  return (
    <aside
      id="rl-research-assistant"
      className="rl-tutor"
      aria-label={t("questions")}
      ref={root}
      data-open={open}
      data-node-bound={!!focus}
      data-docked={open && pinned}
      data-narrow={open && narrow}
      data-coach-appearance={appearance}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open && !e.nativeEvent.isComposing) {
          e.stopPropagation();
          collapse();
        }
      }}
    >
      <button
        type="button"
        hidden={open}
        ref={button}
        {...handle}
        title={t(coachTitles[appearance])}
        className="rl-tutor-launch rl-tutor-primary"
        aria-label={sharing ? t("assistantSharing") : t("assistant")}
        onClick={(e) => {
          if (e.detail && moved.current) return;
          setBesideStudy(!!focus && innerWidth >= 1600 && root.current?.dataset.positionMode !== "custom");
          setOpen(true);
          requestAnimationFrame(() => minimize.current?.focus());
        }}
      >
        {appearance === "coral" ? mark : <CoachMark appearance={appearance} />}
        {sharing && <span className="rl-coach-sharing">{aiUi("共享中")}</span>}
      </button>
      <div className="rl-tutor-panel" hidden={!open}>
        <div className="rl-tutor-row rl-tutor-bar">
          <strong
            tabIndex={narrow ? undefined : 0}
            {...(narrow ? {} : handle)}
            onDoubleClick={narrow ? undefined : reset}
          >
            {mark} {t("assistantLabel")}
          </strong>
          {open && (
            <CoachAppearancePicker
              appearance={appearance}
              onSelect={selectAppearance}
            />
          )}
          <button
            type="button"
            onClick={flip}
            hidden={narrow || pinned}
            className="rl-header-control"
            title={moveLabel}
            aria-label={moveLabel}
          >
            <AssistantIcon
              name={moveTarget === "left" ? "moveLeft" : "moveRight"}
            />
          </button>
          <button
            type="button"
            hidden={availableLayout !== "can-dock"}
            className="rl-pin rl-header-control"
            aria-label={docked ? aiUi("恢复浮动窗口") : aiUi("停靠右侧")}
            title={docked ? aiUi("恢复浮动窗口") : aiUi("停靠右侧")}
            aria-pressed={pinned}
            onClick={toggleDock}
          >
            <AssistantIcon name={docked ? "floating" : "dockRight"} />
          </button>
          <button
            type="button"
            className="rl-header-control"
            aria-label={settings ? t("backChat") : t("modelSettings")}
            title={settings ? t("backChat") : t("modelSettings")}
            data-active={settings}
            disabled={confirming || (settings && profiles.busy)}
            onClick={() => configure(!settings)}
          >
            <AssistantIcon name={settings ? "back" : "settings"} />
          </button>
          <button
            type="button"
            className="rl-header-control"
            aria-label={narrow ? t("backTable") : t("hideCoach")}
            title={narrow ? t("backTable") : t("hideCoach")}
            ref={minimize}
            onClick={collapse}
          >
            <AssistantIcon name={narrow ? "close" : "minimize"} />
          </button>
        </div>
        {settings && (
          <div className="rl-tutor-settings rl-tutor-scroll">
            <AgentProfiles profiles={profiles} disabled={confirming} />
          </div>
        )}
        <AgentThread
          teaching={teaching}
          key={config.provider + ":" + (config.endpoint ?? "")}
          destination={destination}
          settings={() => configure(true)}
          sharing={sharing}
          toggle={toggle}
          issue={issue}
          notice={notice}
          cards={local?.ok ? local.facts.board : undefined}
          suggestionFacts={local?.ok ? local.facts : undefined}
          active={active}
          focus={focus}
          line={local?.ok ? hostActionLine(local.facts.line,locale) : ""}
          board={local?.ok ? local.facts.board.map(cardName).join(" ") : ""}
          panel={focus ? (panelNames()[focus.panel] ?? focus.panel) : ""}
          config={config}
          display={display}
          setConfirming={setConfirming}
        >
          {focus &&
            (local?.ok ? (
              active&&<NodeFacts focus={focus} facts={local.facts} />
            ) : (
              <div role="status" className="rl-tutor-row">
                {local?.message ? (
                  <AgentServiceNotice message={local.message} />
                ) : (
                  aiUi("正在读取本机档案…")
                )}
                {local && (
                  <button type="button" onClick={() => setSnapshot(undefined)}>
                    {aiUi("重试")}
                  </button>
                )}
              </div>
            ))}
        </AgentThread>
      </div>
      {open &&
        !narrow &&
        (pinned ? ["w"] : ["n", "s", "e", "w", "ne", "nw", "se", "sw"]).map(
          (edge) => (
            <span
              aria-hidden="true"
              className="rl-resize"
              key={edge}
              data-resize={edge}
              title={aiUi("拖动调整大小，双击恢复默认尺寸")}
              {...gesture}
              onDoubleClick={reset}
            />
          ),
        )}
    </aside>
  );
}
