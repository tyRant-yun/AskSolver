import type { ProgressSink } from "../../../runtime/engines/resident-progress";
import type {
  ResidentView,
  ResidentCatalog,
} from "../../../runtime/engines/resident-flop";
import { dcfrMaxRounds } from "../../../contracts/solver/resident-worker-pin";
import { connectAnalysis } from "./client";
import { parseRange } from "./range-text";
import { solverStreetMenus } from "./study-draft";
import { compileGameSpec } from "./game-spec";
import type { StudyDraft } from "./study-templates";
export type ResidentKey = Pick<ResidentView, "id" | "manifest">;
export class ResidentRequestError extends Error {
  constructor(readonly code: string, fallback: string) { super(failures[code] ?? fallback); }
}
export async function residentRequest<T>(
  body: unknown,
  onProgress?: ProgressSink,
  study?: { onNode: (node: T) => void; signal: AbortSignal },
  planSignal?: AbortSignal,
): Promise<T> {
  const { token, residentFlop } = await connectAnalysis();
  if (!residentFlop) throw Error("当前工作区没有 GPU 后端。");
  const res = await fetch("/api/analysis/resident-flop", {
    method: "POST",
    headers: {
      Accept: onProgress || study ? "application/x-ndjson" : "application/json",
      "X-Riverline-Session": token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: study?.signal ?? planSignal,
  });
  if (
    (onProgress || study) &&
    res.ok &&
    res.body &&
    res.headers.get("content-type")?.includes("application/x-ndjson")
  ) {
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += value;
        let end;
        while ((end = buffer.indexOf("\n")) >= 0) {
          const event = JSON.parse(buffer.slice(0, end));
          buffer = buffer.slice(end + 1);
          if (event.code) throw new ResidentRequestError(event.code, "GPU 求解失败。");
          if (event.progress) onProgress?.(event.progress);
          if (event.node) study?.onNode(event.node);
          if (event.result) return event.result;
        }
      }
      throw Error("GPU 进度连接中断，请稍后查看研究存档。");
    } finally {
      reader.releaseLock();
    }
  }
  const result = await res.json();
  if (!res.ok)
    throw new ResidentRequestError(result.code,"无法完成 GPU 请求，请检查存档和输入。");
  return result;
}
export const residentJobDiagnostic=(code:string)=>failures[code]??code;
const failures: Record<string, string> = {
  CUDA_POLICY_STORAGE_REQUIRED: "新求解必须保存完整策略；请更新求解器。",
  CUDA_LEGACY_WRITER_RETIRED: "旧值档转存已退役。原策略和已存研究仍保留，不会覆盖或删除。",
  CUDA_STORAGE_TARGET_UNAVAILABLE: "直接保存能力未验证，请检查求解器版本。",
  CUDA_STORAGE_TARGET_BINDING: "研究档来源校验失败，未登记有效研究。",
  CUDA_NATIVE_SOURCE_RETAINED: "直接保存未完成，原生冻结策略已保留，可从研究库恢复，无需重新训练。",
  CUDA_NATIVE_RECOVERY_INVALID: "原生冻结策略恢复校验失败，未登记有效研究。",
  CUDA_PREFLIGHT_TIMEOUT: "GPU 资源预检已超过时间上限，尚未开始求解。可单独提高预检时限。",
  CUDA_PREFLIGHT_WATCHDOG: "GPU 资源预检进程达到外层时间上限且未返回结果，尚未开始求解。可检查本机预检诊断。",
  CUDA_PREFLIGHT_EXIT: "GPU 资源预检进程异常退出，尚未开始求解。若已生成，请保留 last-gpu-preflight.json 供排查。",
  CUDA_PREFLIGHT_BAD_REPLY: "GPU 资源预检没有返回有效回执，尚未开始求解。若已生成，请保留 last-gpu-preflight.json 供排查。",
  CUDA_PREFLIGHT_DEVICE_ERROR: "GPU 设备或驱动未通过资源预检，尚未开始求解。请查看本次诊断中的底层错误签名。",
  CUDA_PREFLIGHT_WORKER_REJECTED: "GPU worker 拒绝资源预检，尚未开始求解。请查看本次诊断，不代表显存不足。",
  CUDA_PREFLIGHT_REJECTED: "GPU 资源预检回执未通过一致性校验，尚未开始求解。请保留本次诊断。",
  CUDA_FULL_READER_TIMEOUT: "Full 已写入，但登记时读取超时。文件及恢复记录已保留，可在研究库重试，无需重新训练。",
  CUDA_FULL_BINDING_REJECTED: "Full 已写入，但存档信息与求解回执不一致，未登记。请保留原档与回执供检查。",
  CUDA_FULL_RECOVERY_READY: "训练已经结束，Full 文件已保留但尚未完成登记。请在研究库重新校验，无需重新训练。",
  CUDA_FULL_POLICY_RETAINED: "Full 保存失败，但冻结策略已保留。请在研究库恢复策略，再生成完整研究，无需重新训练。",
  CUDA_FULL_QUARANTINED: "训练结果的设备或文件校验未通过。候选文件已隔离，不会被当作有效研究。",
  CUDA_RECOVERY_INVALID: "恢复记录与原始输入或文件不匹配，文件已保留，未登记。",
  CUDA_CANCEL_MARKER_FAILED: "未能提交取消请求，求解仍可能在运行。请检查工作区写入权限后重试。",
  CUDA_CANCELLED: "GPU 求解已取消，未登记有效研究。",
  CUDA_SAVE_TIMEOUT: "训练结束后的保存阶段超时，没有可验证的恢复回执。",
  CUDA_RECOVERY_TIMEOUT: "保存失败后的恢复阶段超时，没有可验证的恢复回执。",
  CUDA_FULL_BLOCK_LIMIT: "Full 文件内有一个数据块不符合格式限制（单块须为 1 字节至 128 MiB），不是整份文件超过 128 MiB。未登记研究。",
  CUDA_FULL_SAVE_IO: "Full 保存时文件读写失败，未登记研究。请保留已有文件并查看错误日志。",
  CUDA_FULL_SAVE_FAILED: "训练后的 Full 保存失败。未登记有效研究。",
  CUDA_RLP_PENDING: "训练策略已保留，但首次读回未通过。请在研究库重新校验，无需重新训练。",
  CUDA_LIBRARY_RECOVERY: "此前研究档登记未能恢复，暂不开始新作业；请保留档案及恢复记录。",
  CUDA_FULL_INVALID: "研究档的求值、显存或身份校验失败，未登记。",
  CUDA_FULL_MEMORY: "主机可提交内存不足以完成 Full 编码。",
  CUDA_FULL_QUALITY: "在轮数上限内未通过目标精度复验，未发布研究档。",
  CUDA_FULL_DISK: "研究库配额或磁盘空间不足。",
  CUDA_FULL_SAVED: "研究档已保存，首屏打开失败。请从研究库重新打开。",
  CUDA_EXPORT_FAILED: "导出未完成，请检查工作区可用空间。",
  CUDA_ATTRIBUTION_LIMIT: "归因遍历超出节点预算。",
  CUDA_ATTRIBUTION_EMPTY: "当前策略下没有到达该行动或河牌的组合。",
  CUDA_ATTRIBUTION_INVALID: "终局概率或 EV 合计与固定策略不符，未显示结果。",
  CUDA_EVAL_UNAVAILABLE: "当前运行环境缺少 GPU 研究求值组件。",
  CUDA_EVAL_DISK: "磁盘空间不足，未生成 EV。原策略已保留。",
  CUDA_EVAL_FAILED: "无法生成 EV，请检查求值组件和磁盘空间。原策略已保留。",
  CUDA_EVAL_BINDING_FAILED: "EV 与原始策略不匹配，已拒绝载入。",
  CUDA_ARCHIVE_OUTDATED:
    "旧 GPU 存档未通过当前版本校验，请使用原局面重新求解。",
  CUDA_QUERY_BINDING_FAILED: "策略与节点路径不一致，已停止读取。",
  CUDA_SCHEDULE_UNAVAILABLE: "当前 GPU 引擎不支持该停止方式，请重新打开配置。",
  CUDA_SCHEDULE_MISMATCH: "实际算法、轮数或停止记录不符合请求，已拒绝结果。",
  CUDA_REOPEN_FAILED: "存档与原始输入不匹配或文件不完整，无法读取。",
  CUDA_OVER_BUDGET:
    "GPU 拒绝显存准入；本次没有有效显存测量，不能判定具体限制。未转 CPU。",
  CUDA_TIMEOUT: "超出时间上限，请调整时间或轮数。",
  CUDA_BUSY: "本地 GPU 正在处理其他请求，请稍后重试。",
  CUDA_UNSUPPORTED_BET: "GPU 下注可填 0.01%–1000% 或全下，每席每街最多 8 档且不能重复。",
  CUDA_UNSUPPORTED_RAISE:
    "同街双方普通加注上限须一致（0–4 次）；可填 60%、2.5x。要在该席位的任意合法加注层提供全下，请选 GPU 全下（jam-any）；不支持仅第 N 次全下。",
  CUDA_AVERAGE_STORAGE_UNAVAILABLE:
    "当前 GPU 工作进程不支持河牌均策半宽，未开始求解。",
  CUDA_AVERAGE_STORAGE_MISMATCH:
    "GPU 返回的存储模式或字节数不一致，未接受结果。",
  CUDA_BINARY_SIXTEEN_ROUND_LIMIT: "河牌均策半宽最多 256 轮。",
  CUDA_BUILD_MISMATCH: "本机 GPU 组件版本与配置不一致，已停止。",
  CUDA_WORKER_FAILED:
    "GPU 任务失败。请核对驱动、行动树或存档完整性。未切换为 CPU。",
  CUDA_INVALID_REQUEST: "输入或存档不可用，请检查范围、下注设置和计算预算。",
};
export function residentRanges(draft: StudyDraft) {
  return [draft.oop, draft.ip].map((text) =>
    Object.fromEntries(
      Object.entries(parseRange(text))
        .filter(([, w]) => w > 0)
        .map(([combo, w]) => [combo, w / 10000]),
    ),
  );
}
export function residentSettings(
  draft: StudyDraft,
  rounds: number,
  cap: number,
  dcfr: boolean,
  goal: string,
) {
  const roundLimit = dcfr ? dcfrMaxRounds : 512;
  if (goal && !(Number(goal) > 0 && Number(goal) <= 100))
    throw Error("半 NashConv 目标须大于 0 且不超过 100%。");
  const { board, ranges, potCbb, stackCbb, minBetCbb } = compileGameSpec(draft);
  if (board.length !== 3 || !["compressed", "general"].includes(draft.model))
    throw Error("仅支持翻牌起算，请选择多街菜单模型。");
  if (
    !Number.isInteger(rounds) ||
    rounds < 1 ||
    rounds > roundLimit ||
    !Number.isInteger(cap) ||
    cap < 1 ||
    cap > 10240
  )
    throw Error(`请输入 1–${roundLimit} 轮、1–10240 MiB 的预算。`);
  return {
    profile: dcfr ? "resident-flop-dcfr/1" : "resident-flop-cfr-plus/1",
    ...(goal ? { targetHalfPct: Number(goal) } : {}),
    minBetCbb,
    vramCapBytes: cap * 1048576,
    input: {
      schemaVersion: 8,
      caseId: "resident-flop",
      board,
      pot: potCbb,
      stack: stackCbb,
      ranges,
      streetMenus: solverStreetMenus(draft, true),
      locks: [],
      limits: {
        maxSeconds: Number(draft.maxSeconds),
        maxIterations: rounds,
        targetExploitability: 0,
        maxMemoryBytes: 2147483648,
      },
    },
  };
}

export function gpuRequest(
  draft: StudyDraft,
  source: ResidentCatalog[number] | undefined,
  rounds: string,
  cap: string,
  dcfr: boolean,
  goal: string,
  preflightSeconds: number,
  replaySeconds = 180,
) {
  if (!Number.isInteger(preflightSeconds) || preflightSeconds<1 || preflightSeconds>600) throw Error("预检时限应在 1–600 秒之间。");
  if (source && (!Number.isInteger(replaySeconds) || replaySeconds<1 || replaySeconds>600)) throw Error("求解时限应在 1–600 秒之间。");
  return source
    ? {
        id: source.id,
        manifest: source.manifest,
        rounds: Number(rounds),
        vramCapBytes: Number(cap) * 1048576,
        ...(goal ? { targetHalfPct: Number(goal) } : {}),
        profile: dcfr ? "resident-flop-dcfr/1" : "resident-flop-cfr-plus/1",
        maxSeconds: replaySeconds,
        preflightSeconds,
      }
    : {...residentSettings(draft, Number(rounds), Number(cap), dcfr, goal),preflightSeconds};
}

export const supportsGpu = (draft: StudyDraft, count: number) =>
  count === 3 && ["general", "compressed"].includes(draft.model);
export type { GpuPlan } from "../../../contracts/solver/gpu-preflight";
