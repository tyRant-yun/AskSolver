import { lockPlan, type LockPlan } from "../../../../contracts/research";
import { pairedVersion, type LockPoint } from "../../../../contracts/research-paired";
import type { ArchivedStudyView } from "../../../../contracts/solver/offline-turn-source";
import { getProductLocale } from "../../../i18n/product-locale";
import { actionLabel } from "../action-label";

export const tr = (zh: string, en: string) => getProductLocale() === "en" ? en : zh;
export const seatLabel = (seat: 0 | 1) => seat === 0 ? "OOP" : "IP";
type Path = LockPlan["path"];
export type Bookmark = { path: Path; indices: number[]; board: string[]; trail?: string[] };
export type NodeChoice = Bookmark & Pick<LockPoint, "actor" | "actions"> & { live: string[] };
export type Sheet = { points: (LockPoint & Bookmark)[]; observe: Bookmark[] };
export const initialSheet = (): Sheet => ({ points: [], observe: [] });
export const pathLabel = (path: Path) => path.length ? path.join(" › ") : tr("原档根", "Study root");
export function spotName(point: Bookmark, depth = point.path.length) {
  return point.trail?.slice(0, depth).join(" › ") || pathLabel(point.path.slice(0, depth));
}
export const under = (root: Path, path: Path) => root.every((x, i) => x === path[i]);
export const at = (a: Path, b: Path) => a.length === b.length && under(a, b);
export function rootChoices(path: Path) {
  // A step that deals a card comes from a chance node, never a decision root.
  return [...path, 0].flatMap((step, i) => typeof step === "number" ? [path.slice(0, i)] : []);
}
export function bookmark(view: ArchivedStudyView): Bookmark {
  const trail = view.steps.map((step, i) => {
    if (step.card) return step.card;
    const name = step.decision?.actions[view.path[i]];
    return name && step.decision
      ? seatLabel(step.decision.actor) + " " + actionLabel(name, undefined, getProductLocale())
      : String(view.study.path[i]);
  });
  return { indices: view.path, path: view.study.path, board: view.publicBoard, trail };
}
export function addObservation(sheet: Sheet, node: Bookmark): Sheet {
  if ([...sheet.points, ...sheet.observe].some(p => at(p.path, node.path))) return sheet;
  if (sheet.observe.length >= 8) throw Error(tr("最多附加 8 个观察点", "Up to 8 extra observations"));
  return { ...sheet, observe: [...sheet.observe, node] };
}

export function applyPoint(sheet: Sheet, node: NodeChoice, selection: string[],
  values: Record<string, string>, revise = false): Sheet {
  const { path, indices, actions, board, actor, live } = node;
  const previous = sheet.points.find(p => at(p.path, path));
  if (sheet.points.some(p => p.actor !== actor) || (previous && !at(previous.actions, actions)))
    throw Error(tr("请保持同一锁定席和原节点动作", "Keep the same opponent and original action menu"));
  if (!previous && sheet.points.length >= 8) throw Error(tr("最多锁定 8 个节点", "Up to 8 locks"));
  const eligible = new Set(live);
  if (!selection.length || selection.some(h => !eligible.has(h)) || new Set(selection).size !== selection.length)
    throw Error(tr("请选择有相容到达的实体组合", "Select live physical combinations"));
  if (!revise && selection.some(h => previous?.rows[h]))
    throw Error(tr("含已锁定手牌，请明确选择替换", "Choose Replace to revise a locked hand"));
  const specified = Object.entries(values).filter(([, v]) => v.trim() !== "");
  const fixed = Object.fromEntries(specified.map(([k, v]) => [k, Number(v) / 100]));
  const total = Object.values(fixed).reduce((s, x) => s + x, 0);
  if (actions.length < 2 || !specified.length || Object.entries(fixed).some(([k, x]) =>
    !actions.includes(k) || !Number.isFinite(x) || x < 0 || x > 1) || total > 1 + 1e-12 ||
    (specified.length === actions.length && Math.abs(total - 1) > 1e-12))
    throw Error(tr("至少固定一个动作，填满时频率合计须为 100%", "Fix an action. A complete row must sum to 100%"));
  const rows = { ...previous?.rows, ...Object.fromEntries(selection.map(h => [h, fixed])) };
  const point = { path, indices, actions, board, actor, rows, trail: node.trail };
  return {
    points: previous ? sheet.points.map(p => p === previous ? point : p) : [...sheet.points, point],
    observe: sheet.observe.filter(p => !at(p.path, path)),
  };
}

export type Settings = {
  studyId: string; policySha256: string; root: Path; mode: LockPlan["mode"]; rounds: string; target: string;
};
export function makePairedPlan(sheet: Sheet, cfg: Settings): LockPlan {
  const { studyId, policySha256, mode, root } = cfg;
  const [first, ...rest] = sheet.points;
  if (!first) throw Error(tr("请先应用一个锁定点", "Apply at least one lock"));
  if ([...sheet.points, ...sheet.observe].some(p => !under(root, p.path)))
    throw Error(tr("当前根未覆盖所有节点，请显式选择更早的观察根", "Select an earlier root to cover all nodes"));
  const extra = rest.map(({ path, actor, actions, rows }) => ({ path, actor, actions, rows }));
  const plan = lockPlan.safeParse({
    studyId, root, path: first.path, mode, rounds: mode === "response" ? 1 : Number(cfg.rounds),
    rule: { kind: "manual", rows: first.rows },
    paired: {
      version: pairedVersion, policySha256, actor: first.actor, actions: first.actions, extra,
      observe: sheet.observe.map(p => p.path), targetPctPot: mode === "response" ? .01 : Number(cfg.target),
    },
  });
  if (!plan.success) throw Error(tr("请核对组合、预算轮数及目标百分比", "Check hands, round limit and target"));
  return plan.data;
}
