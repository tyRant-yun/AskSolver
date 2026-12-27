import { useEffect, useState, type ReactNode } from "react";
import type { ArchivedStudyView } from "../../../../contracts/solver/offline-turn-source";
import { getProductLocale } from "../../../i18n/product-locale";
import { Board } from "../../../shared/ui";
import { readArchive } from "../archive-query";
import { archiveNumber, frequency, lockAction } from "../archive-display";
import { message } from "./research";
import { HelpButton } from "./LockHelp";
import { lockRate } from "./lock-rates";
import {
  addObservation, applyPoint, at, bookmark, pathLabel, seatLabel, spotName, tr, type Bookmark, type Sheet,
} from "./paired-model";

type PickerProps = {
  anchor: ArchivedStudyView;
  cursor: Bookmark;
  sheet: Sheet;
  navigate: (next: Bookmark) => void;
  update: (next: Sheet) => void;
  dirty: boolean;
  mark: (pending: boolean) => void;
};
export const label = (name: string) => lockAction(name, getProductLocale());
const number = (n: number) => archiveNumber(n, " bb");

function HandPicker({ view, sheet, update, mark }: Pick<PickerProps, "sheet" | "update" | "mark"> & { view: ArchivedStudyView }) {
  const [selected, select] = useState<string[]>([]);
  const [filter, search] = useState("");
  const [values, edit] = useState<Record<string, string>>({});
  const [error, warn] = useState("");
  const { actor, study } = view;
  if (actor == null) return null;
  if (study.actions.length < 2 || !study.absoluteReach)
    return <p>{tr("此处是强制行动或原档到达为零，只能观察。", "Forced or unreachable in the source. Observation only.")}</p>;
  if (sheet.points.length && sheet.points[0].actor !== actor)
    return <p>{tr("此席为应对方。可观察此处，或继续选择对手行动。", "This seat responds. Observe it or continue to the locked opponent.")}</p>;
  const live = (view.rows ?? []).filter(row => row.compatibleMass > 0 && row.allocation);
  const visible = live.filter(row => (row.combo + " " + row.hand).toLowerCase().includes(filter.trim().toLowerCase()));
  const chosen = new Set(selected);
  const first = live.find(row => chosen.has(row.combo));
  const previous = sheet.points.find(p => at(p.path, study.path));
  const replacing = selected.filter(hand => previous?.rows[hand]).length;
  const pending = Object.values(values).some(x => x !== "");
  function choose(hands: string[]) {
    select(hands);
    warn("");
    mark(!!hands.length || pending);
  }
  function clear() {
    edit({});
    select([]);
    warn("");
    mark(false);
  }
  function apply() {
    if (actor == null) return;
    try {
      update(applyPoint(sheet, { ...bookmark(view), actor, actions: study.actions, live: live.map(r => r.combo) },
        selected, values, replacing > 0));
      clear();
    } catch (e) { warn(message(e)); }
  }
  return <div className="pl-hands">
    <div className="pl-line">
      <h3>{tr("实体组合", "Physical hands")} · {selected.length}/{live.length}<HelpButton topic="hands" /></h3>
      <button type="button" onClick={() => choose(live.map(x => x.combo))}>{tr("全选可达", "All live")}</button>
      <button type="button" onClick={clear}>{tr("清空输入", "Clear input")}</button>
    </div>
    <div className="pl-line">
      <input type="search" placeholder={tr("筛选组合或牌型", "Filter hand or class")} maxLength={4}
        aria-label={tr("筛选组合", "Filter hands")} value={filter} onChange={e => search(e.target.value)} />
      <button type="button" disabled={!visible.length} onClick={() => choose(visible.map(r => r.combo))}>
        {tr("仅选筛选结果", "Select matches")} · {visible.length}</button>
    </div>
    <div className="pl-combos" role="group" aria-label={tr("有到达的组合", "Reached hands")}>
      {visible.map(row => <button type="button" key={row.combo} aria-pressed={chosen.has(row.combo)}
        title={row.combo + " · " + frequency(row.conditionalProbability)}
        onClick={() => choose(chosen.has(row.combo) ? selected.filter(x => x !== row.combo) : [...selected, row.combo])}>
        {row.combo}{previous?.rows[row.combo] && <span aria-hidden>✓</span>}
      </button>)}
      {!visible.length && <p>{tr("没有匹配且可达的组合", "No matching live hands")}</p>}
    </div>
    <div className="pl-inputs">
      {study.actions.map((name, i) => <label key={name}>{label(name)} %
        <input type="number" min="0" max="100" step="any" value={values[name] ?? ""}
          placeholder={selected.length === 1 && first?.allocation ? tr("原 ", "Was ") + lockRate(first.allocation[i]) : tr("自由", "Free")}
          onChange={e => {
            const next = { ...values, [name]: e.target.value };
            edit(next);
            mark(!!selected.length || Object.values(next).some(x => x !== ""));
            warn("");
          }} />
      </label>)}
    </div>
    <p>{tr("每手固定相同百分比。留空分配剩余概率，0 表示禁用。", "Set each selected hand. Blank leaves the remainder free. Zero forbids an action.")}<HelpButton topic="manual" /></p>
    {error && <p role="alert">{error}</p>}
    <button className="pl-apply" type="button" onClick={apply} disabled={!selected.length || !pending}>
      {replacing ? tr("替换已有约束", "Replace existing locks") + " (" + replacing + ") · " : ""}
      {tr("应用到 ", "Apply to ") + selected.length + tr(" 手", " hands")}
    </button>
  </div>;
}

export function PairedPicker(props: PickerProps) {
  const { anchor, cursor, sheet, navigate, update, dirty } = props;
  const included = [...sheet.points, ...sheet.observe].some(p => at(p.path, cursor.path));
  return <PhysicalPicker anchor={anchor} cursor={cursor} navigate={navigate} dirty={dirty}
    tools={view=><button type="button" disabled={!view || dirty || included || sheet.observe.length === 8}
      onClick={() => view && update(addObservation(sheet, bookmark(view)))}>
      {included ? tr("已选节点", "Included") : tr("加入观察", "Observe here")}</button>}>
    {view=><HandPicker view={view} sheet={sheet} mark={props.mark} update={update} />}
  </PhysicalPicker>;
}

type Browse = Pick<PickerProps,"anchor"|"cursor"|"navigate"|"dirty"> & {
  tools?:(view?:ArchivedStudyView)=>ReactNode;
  children:(view:ArchivedStudyView)=>ReactNode;
};
export function PhysicalPicker({anchor,cursor,navigate,dirty,tools,children}:Browse) {
  const current = at(anchor.study.path, cursor.path) && anchor.actor === anchor.player ? anchor : undefined;
  const [view, show] = useState<ArchivedStudyView | undefined>(current);
  const [failure, setFailure] = useState("");
  const [reload, refresh] = useState(0);
  const study = anchor.key, identity = anchor.identity, policy = anchor.study.lockReference?.sourcePolicySha256;
  const game = anchor.study.gameId, context = anchor.study.contextId;
  useEffect(() => {
    if (current) return;
    const ctrl = new AbortController();
    setFailure("");
    void readArchive({ study, profile: "solutions", path: cursor.indices.join(".") }, ctrl.signal)
      .then(next => {
        if (ctrl.signal.aborted) return;
        if (next.nonterminalEv !== "ARCHIVED" || next.identity !== identity ||
            next.study.gameId !== game || next.study.contextId !== context ||
            !at(next.study.path, cursor.path) || !at(next.publicBoard, cursor.board) ||
            next.study.lockReference?.sourcePolicySha256 !== policy ||
            (next.kind === "decision" && next.actor !== next.player))
          throw Error(tr("节点或参考策略已变更，请重开。", "The node or source changed. Reopen this study."));
        show(next);
      }).catch(e => { if (!ctrl.signal.aborted) setFailure(message(e)); });
    return () => ctrl.abort();
  }, [study, identity, game, context, policy, cursor, current, reload]);
  const up = (depth: number) => {
    const path = cursor.path.slice(0, depth);
    const deals = cursor.path.slice(depth).filter(x => typeof x === "string").length;
    navigate({ path, indices: cursor.indices.slice(0, depth), board: cursor.board.slice(0, cursor.board.length - deals) });
  };
  return <section className="pl-picker">
    <div className="pl-line">
      <button type="button" disabled={dirty || !cursor.path.length} onClick={() => up(0)}>{tr("原档根", "Study root")}</button>
      <button type="button" disabled={dirty || !cursor.path.length} onClick={() => up(cursor.path.length - 1)}>{tr("上一步", "Back")}</button>
      <span className="pl-path" title={pathLabel(cursor.path)}>{view ? spotName(bookmark(view)) : pathLabel(cursor.path)}</span>
      {tools?.(view)}
    </div>
    {failure ? <p role="alert">{failure} <button type="button" onClick={() => refresh(x => x + 1)}>{tr("重试", "Retry")}</button></p>
      : !view ? <p role="status">{tr("读取原档策略…", "Loading source strategy…")}</p> : <>
        <div className="pl-spot"><Board cards={view.publicBoard} small />
          <strong>{view.actor == null ? (view.kind === "chance" ? tr("发牌", "Deal") : tr("终局", "End")) : seatLabel(view.actor)}</strong>
          <span>{tr("底池 ", "Pot ")}{number(view.potBb)}</span>
          <span>{tr("到达 ", "Reach ")}{frequency(view.study.absoluteReach)}</span>
        </div>
        {!!view.menu?.length && <div className="pl-next">
          <span>{tr("前往", "Follow")}</span>
          {view.menu.map(item => <button type="button" disabled={dirty || cursor.path.length >= 24}
            key={item.index} title={item.card ? frequency(item.frequency) : lockRate(item.frequency)}
            onClick={() => navigate({
              path: [...cursor.path, item.card ?? item.index], indices: [...cursor.indices, item.index],
              board: item.card ? [...cursor.board, item.card] : cursor.board,
            })}>
            {item.card ?? label(view.study.actions[item.index])}
            {item.frequency != null && <small>{item.card ? frequency(item.frequency) : lockRate(item.frequency)}</small>}
          </button>)}
        </div>}
        {children(view)}
      </>}
  </section>;
}
