import { setupLabel } from "../../i18n/study-setup";
import type { CpuSaveProgress } from "../../../contracts/solver/cpu-save-progress";
const savePhaseLabels: Record<CpuSaveProgress["phase"], Parameters<typeof setupLabel>[0]> = {
  "prepare-frozen": "准备冻结策略",
  "evaluate-bank": "计算档案数据",
  "encode-bank": "编码档案组",
  "wait-encode": "等待编码完成",
  "write-bank": "写入档案组",
  "quantize-policy": "压缩策略频率",
  "replay-quantized": "复算压缩策略",
  "encode-residual": "编码数值差量",
  "compress-policy": "压缩档案数据",
  "root-check": "核对根节点",
  "flush-manifest": "写入目录及落盘",
};

export function CpuArchiveProgress({ progress, stopped = false }: {
  progress: CpuSaveProgress;
  stopped?: boolean;
}) {
  const complete = progress.totalGroups !== null && progress.completedGroups === progress.totalGroups;
  const label = setupLabel("已写入档案组");
  return (
    <div data-save-progress-phase={progress.phase}>
      <span>{setupLabel(savePhaseLabels[progress.phase])}</span>
      {progress.totalGroups !== null && (
        <span> · {label} {progress.completedGroups}/{progress.totalGroups}</span>
      )}
      {!stopped && <span> · {setupLabel("编码线程")} {progress.encoderWorkers}</span>}
      {!stopped && !complete && progress.estimatedRemainingSeconds !== null && (
        <span> · {setupLabel("预计组写入剩余约 ")}{Math.ceil(progress.estimatedRemainingSeconds)}{setupLabel(" 秒")}</span>
      )}
      {!stopped && !complete && (
        <progress aria-label={label} max={progress.totalGroups ?? undefined}
          value={progress.totalGroups === null ? undefined : progress.completedGroups} />
      )}
    </div>
  );
}
