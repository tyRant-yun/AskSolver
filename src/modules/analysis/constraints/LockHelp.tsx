import {
  cloneElement, createContext, useCallback, useContext, useEffect, useId, useRef, useState,
  type ReactElement, type ReactNode,
} from "react";
import { useProductLocale } from "../../../i18n/product-locale";
import { Icon } from "../../../shared/ui";
import { guidance, type HelpTopic } from "./lock-guidance";
import { tr } from "./paired-model";
import { lockRate, shiftedRate } from "./lock-rates";
import "./lock-help.css";

type HelpState = {
  id: string;
  topic?: HelpTopic;
  toggle: (topic: HelpTopic, source: HTMLButtonElement) => void;
  close: () => void;
};
const Help = createContext<HelpState | null>(null);

// The editor and the practice calculation never share state or submit actions.
export function LockHelp({ children }: { children: ReactNode }) {
  const id = useId();
  const [topic, show] = useState<HelpTopic>();
  const origin = useRef<HTMLButtonElement | null>(null);
  const close = useCallback(() => show(undefined), []);
  useEffect(() => {
    if (topic) return;
    // Let the narrow layout restore the editor's own scroll container first.
    origin.current?.focus();
    origin.current = null;
  }, [topic]);
  function toggle(next: HelpTopic, source: HTMLButtonElement) {
    if (topic === next) return close();
    origin.current = source;
    show(next);
  }
  return <Help.Provider value={{ id, topic, toggle, close }}>{children}</Help.Provider>;
}

export function HelpButton({ topic }: { topic: HelpTopic }) {
  const help = useContext(Help);
  const en = useProductLocale().locale === "en";
  if (!help) return null;
  const text = guidance[topic][0][en ? 1 : 0];
  const full = topic === "guide" || topic === "paired" || topic === "rejected" || topic === "reconnect";
  return <button type="button" className={"rl-lock-hint" + (full ? " rl-lock-guide-link" : "")}
    aria-label={full ? text : en ? text + " help" : text + "说明"}
    aria-expanded={help.topic === topic} aria-controls={help.id}
    onClick={e => help.toggle(topic, e.currentTarget)}>
    <Icon name="info" size={15} />{full && text}
  </button>;
}

// Keep the help button outside the label so it cannot change the input,
// become part of its accessible name or trigger a selection by accident.
export function LockField({ title, topic, children }: {
  title: string; topic: HelpTopic; children: ReactElement<{ id?: string }>;
}) {
  const id = useId();
  return <div className="rl-lock-field">
    <div className="rl-lock-caption"><label htmlFor={id}>{title}</label><HelpButton topic={topic} /></div>
    {cloneElement(children, { id })}
  </div>;
}

function Practice({ delta, adjust }: { delta: string; adjust: (value: string) => void }) {
  const target = shiftedRate(.6525, delta);
  const invalid = target != null && (target < 0 || target > 1);
  const id = useId();
  return <div className="rl-lock-practice">
    <label htmlFor={id}>{tr("练习调整（百分点）", "Practice change (pp)")}</label>
    <input id={id} type="number" min="-65.25" max="34.75" step="any" value={delta}
      onChange={e => adjust(e.target.value)} aria-invalid={invalid} />
    <output htmlFor={id}>65.25% → {invalid
      ? tr("超出 0%–100%", "Outside 0%–100%") : lockRate(target, true)}</output>
    <small>{tr("仅试算，不改草稿", "Practice only. Draft unchanged.")}</small>
  </div>;
}

export function LockGuideBody({ topic }: { topic?: HelpTopic }) {
  const en = useProductLocale().locale === "en";
  const [delta, adjust] = useState("-10");
  if (!topic) return null;
  if (topic === "guide") return <>
    <Practice delta={delta} adjust={adjust} />
    <ol>
      <li>{tr("在底池 100 bb、OOP 可行动的河牌起点打开节点锁定。确认当前锁点，把观察根也选在河牌起点。",
        "Open Node Lock at a 100 bb river root with OOP to act. Check the lock and choose that same river root as observation root.")}</li>
      <li>{tr("选总频率、受限均衡、下注至 50 bb。调整填 −10，轮数填 80。示例原频率 65.25%，目标 55.25%。相对少 10% 才是 58.725%。",
        "Choose Aggregate frequency, Constrained equilibrium and Bet to 50 bb. Enter −10 and 80 iterations. A 65.25% rate becomes 55.25%. A relative 10% cut would give 58.725%.")}</li>
      <li>{tr("点预览约束，核对本档的目标和内存。通过后提交实验，原档保持只读。用原权重核对目标，再看新到达下的实际频率和同一席的 EV。",
        "Preview constraints. Check your study’s target and memory before submitting. The source stays read-only. Check the target under source weights, then actual frequency under new reach and EV for the same seat.")}</li>
    </ol>
  </>;
  if (topic === "paired") return <ol>
    <li>{tr("沿行动线找到对手有多个动作的决策。选中一手可达组合。若这手原下注 65.25%，想少 10 个百分点，就填最终频率 55.25%，再点应用。这里只改所选手牌。",
      "Follow the line to an opponent decision with multiple actions. Pick a live hand. For a 10-point cut from 65.25%, enter the final 55.25% and apply. Only selected hands change.")}</li>
    <li>{tr("按需加入同席锁点和观察点，选择能覆盖它们的观察根。固定对手看最佳回应的变化，双方重求则设置每侧轮数上限和收敛目标。",
      "Add same-seat locks and observations as needed. Choose a root covering them all. Freeze opponent compares best responses. For Re-solve both, choose rounds per run and a convergence target.")}</li>
    <li>{tr("点预检成本，核对每手频率、节点和内存，再确认计算。比较同一席锁前锁后的根 EV。报告可从本档实验历史重开。",
      "Check cost, verify the rows, nodes and memory, then run. Compare root EV for the same seat before and after locking. Reopen the report from History.")}</li>
  </ol>;
  return <p>{guidance[topic][1][en ? 1 : 0]}</p>;
}

export function LockHelpPanel() {
  const help = useContext(Help);
  const en = useProductLocale().locale === "en";
  const panel = useRef<HTMLElement>(null);
  const topic = help?.topic;
  const close = help?.close;
  useEffect(() => {
    if (!topic || !panel.current) return;
    panel.current.scrollTop = 0;
    panel.current.focus();
  }, [topic]);
  useEffect(() => {
    const dialog = panel.current?.closest("dialog");
    if (!topic || !dialog || !close) return;
    // Escape must close the guide first, including from the editor beneath it.
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      close?.();
    }
    dialog.addEventListener("keydown", escape);
    return () => dialog.removeEventListener("keydown", escape);
  }, [topic, close]);
  if (!help) return null;
  return <section className="rl-lock-guide" ref={panel} hidden={!topic} tabIndex={-1}
    id={help.id} aria-labelledby={topic ? help.id + "-title" : undefined}>
    {topic && <div className="rl-lock-guide-heading">
      <h3 id={help.id + "-title"}>{guidance[topic][topic === "guide" || topic === "paired" ? 1 : 0][en ? 1 : 0]}</h3>
      <button type="button" onClick={close} aria-label={tr("关闭说明", "Close guide")}>
        <Icon name="close" size={15} />
      </button>
    </div>}
    <LockGuideBody topic={topic} />
  </section>;
}

export function LockNotice({ error, submitted = false }: { error: string; submitted?: boolean }) {
  return <div className="rl-lock-notice">
    <span role="alert">{error}</span>
    <HelpButton topic={submitted ? "reconnect" : "rejected"} />
  </div>;
}
