import type { CpuSaveProgress, CpuSaveResources } from "../../../contracts/solver/cpu-save-progress";
import { hasResidentJamAny } from "../../../contracts/solver/resident-menus";
import { encodeCpuMenu } from "../../../contracts/solver/cpu-menu";
import { openingPercentList } from "./opening-percent";
import { compileGameSpec } from "./game-spec";
import { centibb } from "./river-tree-draft";
import type { StudyDraft } from "./study-templates";
import { call } from "./compact-api";
import { qualityTargetCbb } from "../../../contracts/study-quality";
import type { CpuJobOptions } from "../../../contracts/solver/cpu-optional";

export const cpuRoundLimit = 1000;
export const effectiveRounds = (d: StudyDraft) =>
  Math.min(cpuRoundLimit, Number(d.maxIterations));
export const supportsCpu = (d: StudyDraft, count: number) =>
  count >= 3 && count <= 5 && ["general", "compressed"].includes(d.model);
function amounts(value: string, raise: boolean, field: string) {
  try {
    return encodeCpuMenu(raise ? value : openingPercentList(value), raise);
  } catch (error) {
    throw Error(
      field + "：" + (error instanceof Error ? error.message : String(error)),
    );
  }
}
export function compactFrame(d: StudyDraft) {
  const { board, ranges, potCbb, stackCbb, minBetCbb, streetMenus } =
    compileGameSpec(d);
  const remaining = (["flop", "turn", "river"] as const).slice(
    board.length - 3,
  );
  const streets = remaining.map((st) => {
    const seats = streetMenus[st];
    const streetName = { flop: "翻牌", turn: "转牌", river: "河牌" }[st];
    const label = (i: number) => streetName + (i === 0 ? " OOP " : " IP ");
    const parsed = seats.map(({ raise }, i) => {
      if (hasResidentJamAny(raise) || hasResidentJamAny(seats[i].bet))
        throw Error(
          label(i) +
            "GPU 任意层全下（jam-any）不能用于 CPU。CPU 仅支持受上限约束的加注 jam。",
        );
      const raw = raise.trim();
      const prefix = raw.match(/^@([0-4]):/);
      if (!prefix && raw.startsWith("@"))
        throw Error(label(i) + "加注：上限前缀须为 @0: 至 @4:");
      const body = raw.slice(prefix?.[0].length ?? 0);
      return { body, limit: prefix ? Number(prefix[1]) : body ? 1 : undefined };
    });
    const [a, b] = parsed;
    if (a.limit !== undefined && b.limit !== undefined && a.limit !== b.limit)
      throw Error(streetName + "：请统一同街双方加注上限");
    const cap = a.limit ?? b.limit ?? 0;
    return [
      cap,
      ...seats.map((x, i) => amounts(x.bet, false, label(i) + "下注")),
      ...parsed.map(({ body }, i) =>
        cap
          ? amounts(
              cap === 1
                ? body
                    .split(/[,，]/)
                    .map((t) => t.trim().replace(/^@1:/, ""))
                    .join(",")
                : body,
              true,
              label(i) + "加注",
            )
          : "-",
      ),
    ].join("/");
  });
  const hands = ranges.map((r) =>
    Object.entries(r)
      .map(([hand, w]) => hand + ":" + w)
      .sort()
      .join(","),
  );
  return [
    "riverline-current/2",
    board.join(","),
    potCbb,
    stackCbb,
    minBetCbb,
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
  quality: "已完成一次精度检查",
  check: "最终策略评估",
  freezing: "冻结策略与展开物理出张",
  encoding: "准备存档并计算报告值",
  readback: "重新打开研究档并读取根节点",
  replaying: "独立复核存档策略",
  publishing: "发布并登记研究档",
  saving: "求值、压缩与写入 S3",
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
  phaseStartedAt?: number;
  saveProgress?: CpuSaveProgress;
  saveResources?: CpuSaveResources;
  failedPhase?: string;
  failedPhaseElapsedMs?: number;
  cancelRequested?: boolean;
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
    encoderWorkers?: number;
    spoolBytes?: number;
    sourceSpoolEncoding?: string;
    targetIntent?: import("../../../contracts/solver/storage-target").StorageTargetIntent;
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
  options: CpuJobOptions = {},
): Promise<State> {
  return call(action, {
    frame: compactFrame(draft),
    mode,
    bits,
    threads: workers,
    audit,
    ...options,
    rounds: effectiveRounds(draft),
    ms: Number(draft.maxSeconds) * 1000,
    target: qualityTargetCbb(Number(draft.targetQuality), centibb(draft.pot)),
    name: draft.name.trim() || street + "研究",
  });
}
