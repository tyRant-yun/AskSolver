import { effectiveStudyRanges } from "./range-text";
import { centibb } from "./river-tree-draft";
import type { StudyDraft } from "./study-templates";
import { call } from "./compact-api";

export const cpuRoundLimit = 1000;
export const effectiveRounds = (d: StudyDraft) =>
  Math.min(cpuRoundLimit, Number(d.maxIterations));
export const supportsCpu = (d: StudyDraft, count: number) =>
  count >= 3 && count <= 5 && ["general", "compressed"].includes(d.model);
function amounts(value: string, raise: boolean) {
  if (!value.trim()) return "-";
  return value
    .split(/[,，]/)
    .map((raw) => {
      const t = raw.trim().toLowerCase();
      if (raise && ["jam", "all-in", "a"].includes(t)) return "jam";
      const multiple = raise && t.endsWith("x");
      if (!(multiple ? /^\d+(\.\d{1,4})?x$/ : /^\d+(\.\d{1,2})?%$/).test(t))
        throw Error("请输入 33%,75% 一类底池比例，加注也可填 2.5x");
      const v = Math.round(Number(t.slice(0, -1)) * (multiple ? 10000 : 100));
      if (v < 1 || v > 100000 || (multiple && v <= 10000))
        throw Error("下注或加注尺度超出范围");
      return String(v) + (multiple ? "x" : "");
    })
    .join(",");
}
export function compactFrame(d: StudyDraft) {
  const { board, ranges } = effectiveStudyRanges(d.oop, d.ip, d.board);
  if (
    board.length < 3 ||
    board.length > 5 ||
    centibb(d.pot) < 1 ||
    centibb(d.stack) < 1
  )
    throw Error("请填写 3 至 5 张公共牌、底池及后手");
  const remaining = (["flop", "turn", "river"] as const).slice(
    board.length - 3,
  );
  const streets = remaining.map((st) => {
    const seats = d.streetMenus[st];
    const limits = seats.map((x) => x.raise.match(/^@([0-4]):/)?.[1]);
    if (limits[0] !== limits[1]) throw Error("请统一同街双方加注上限");
    const cap = Number(
      limits[0] ?? (seats.some((x) => x.raise.trim()) ? 1 : 0),
    );
    return [
      cap,
      ...seats.map((x) => amounts(x.bet, false)),
      ...seats.map((x) =>
        cap ? amounts(x.raise.replace(/^@[1-4]:/, ""), true) : "-",
      ),
    ].join("/");
  });
  const hands = ranges.map((r) =>
    Object.entries(r.weights)
      .map(([hand, w]) => hand + ":" + w / 10000)
      .sort()
      .join(","),
  );
  return [
    "riverline-current/2",
    board.join(","),
    centibb(d.pot),
    centibb(d.stack),
    1,
    ...hands,
    ...streets,
    "",
  ].join("\n");
}
export const reasons: Record<string, string> = {
  "library byte limit": "研究库容量不足",
  "study, library or disk capacity exceeded during write":
    "写入时研究库或磁盘可用空间不足",
  memory: "可用内存不足，含独立复核",
  "memory-guard": "系统无法启用内存保护，请检查进程限制后重试",
  "thread-limit": "线程数超过当前 CPU 上限，请降低线程数后重新预检",
  arguments: "引擎拒绝计算参数，请检查轮次、时限和目标误差",
  "worker-pipe": "CPU 进程在接收局面时断开，请重新预检",
  worker: "CPU 进程异常退出，请检查可用资源后重试",
  protocol: "CPU 返回结果不完整，请检查引擎版本",
  capacity: "行动树超过引擎容量，请减少下注尺度或加注次数",
  topology: "行动树结构校验失败，请检查行动设置",
  numerical: "计算结果未通过数值复核，已停止保存",
  verification: "研究档案未通过独立复核，已停止保存",
  "storage-limit": "研究库或磁盘可用空间不足",
  "input-street": "请检查当前公共牌和剩余街的下注设置",
  format: "行动树超出当前研究格式的容量",
  index: "研究索引超出容量",
  disk: "临时磁盘空间不足",
  "insufficient free disk": "目标磁盘空间不足",
  "unsupported-template": "当前行动树超出完整存档支持范围",
  "input-or-unsupported": "请检查双方范围、下注尺度和加注规则",
  cancelled: "本次计算已取消",
};
export const stages: Record<string, string> = {
  planning: "规划行动树",
  plan: "正在核对资源",
  running: "正在训练",
  iteration: "正在训练",
  quality: "检查误差",
  check: "整理策略",
  replaying: "独立复核存档策略",
  publishing: "完成存档",
  saving: "写入 S3 研究档",
  verifying: "校验研究档",
  saved: "已保存",
  planned: "预检完成",
  failed: "未完成",
};
export type State = {
  stage: string;
  id: string;
  key?: string;
  name?: string;
  message?: string;
  roundsLimit?: number;
  done?: number;
  total?: number;
  data?: Record<string, string>;
  plan?: {
    nodes: number;
    estimate: number;
    ram: number;
    room: number;
    disk: number;
    blocked: string[];
  };
};

export function cpuRequest(
  action: "plan" | "run",
  draft: StudyDraft,
  mode: string,
  bits: number,
  workers: number,
  street: string,
  audit = false,
): Promise<State> {
  return call(action, {
    frame: compactFrame(draft),
    mode,
    bits,
    threads: workers,
    audit,
    rounds: effectiveRounds(draft),
    ms: Number(draft.maxSeconds) * 1000,
    target: (Number(draft.targetQuality) * centibb(draft.pot)) / 100,
    name: draft.name.trim() || street + "研究",
  });
}
