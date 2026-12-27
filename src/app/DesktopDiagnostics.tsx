import { useEffect, useRef, useState } from "react";
import {
  desktopDiagnostic,
  redactedDiagnostic,
  type DesktopDiagnostic,
  type DesktopSnapshot,
} from "../../contracts/desktop-platform";
import { downloadText } from "../shared/download";
import { useProductLocale } from "../i18n/product-locale";
import { desktopRequest, size } from "./desktop-status";

export function Diagnostics({ snapshot: s }: { snapshot: DesktopSnapshot }) {
  const zh = useProductLocale().locale === "zh-CN";
  const [data, set] = useState<DesktopDiagnostic>();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  async function check() {
    if (active.current) return;
    const req = (active.current = new AbortController());
    setBusy(true);
    setError(false);
    set(undefined);
    try {
      const report = desktopDiagnostic.parse(
        await desktopRequest("diagnose", undefined, req.signal),
      );
      if (!req.signal.aborted) set(report);
    } catch {
      if (!req.signal.aborted) setError(true);
    } finally {
      active.current = null;
      if (!req.signal.aborted) setBusy(false);
    }
  }
  const yes = (v: boolean) =>
    v ? (zh ? "已通过" : "Passed") : zh ? "未通过" : "Failed";
  const unknown = zh ? "未测得" : "Unavailable";
  const u = s.usage;
  const errors = s.tasks
    .filter((t) => t.status === "failed" || t.status === "interrupted")
    .slice(0, 3);
  function save(d: DesktopDiagnostic) {
    downloadText(
      "asksolver-diagnostics.json",
      JSON.stringify(redactedDiagnostic(s, d), null, 2),
      "application/json",
    );
  }
  return (
    <div className="as-compute-items as-activity-view as-diagnostics">
      <p>
        {zh
          ? "检查随包运行文件、工作区和系统驱动。只在本机运行，不启动训练。"
          : "Check packaged workers, workspace and system drivers locally. No training is run."}
      </p>
      <div className="as-compute-actions">
        <button type="button" onClick={() => void check()} disabled={busy}>
          {busy
            ? zh
              ? "正在检测…"
              : "Checking…"
            : zh
              ? "运行检测"
              : "Run checks"}
        </button>
        {data && (
          <button type="button" onClick={() => save(data)}>
            {zh ? "导出脱敏诊断" : "Export redacted report"}
          </button>
        )}
      </div>
      {error && (
        <p role="alert">
          {zh
            ? "检测未完成，请稍后重试。"
            : "Checks could not finish. Try again."}
        </p>
      )}
      {data && (
        <>
          <p className="as-diagnostics-note">
            {zh
              ? "导出 JSON 仅包含版本、资源读数、校验状态和错误码。牌局、路径和设备名称不会写入。"
              : "The JSON file contains versions, resource counters, check results and error codes. Hands, paths and device names are excluded."}
          </p>
          <dl>
            <dt>{zh ? "版本" : "Version"}</dt>
            <dd>
              {data.version || unknown} · {data.product.slice(0, 10) || unknown}
            </dd>
            <dt>Core / Compact</dt>
            <dd>
              {data.core.slice(0, 9) || unknown} /{" "}
              {data.compact.slice(0, 9) || unknown}
            </dd>
            <dt>{zh ? "逻辑处理器" : "Logical CPUs"}</dt>
            <dd>
              {data.logicalCpu} · AVX2{" "}
              {data.avx2 ? (zh ? "可用" : "available") : unknown}
            </dd>
            <dt>{zh ? "CPU 文件" : "CPU files"}</dt>
            <dd data-ok={data.cpuFiles}>{yes(data.cpuFiles)}</dd>
            <dt>{zh ? "GPU 文件" : "GPU files"}</dt>
            <dd data-ok={data.gpuFiles}>{yes(data.gpuFiles)}</dd>
            <dt>{zh ? "工作区读写" : "Workspace access"}</dt>
            <dd data-ok={data.writable}>{yes(data.writable)}</dd>
            <dt>{zh ? "可用空间" : "Free disk"}</dt>
            <dd>{data.diskFree === null ? unknown : size(data.diskFree)}</dd>
            <dt>{zh ? "CUDA 驱动接口" : "CUDA driver API"}</dt>
            <dd>
              {data.cuda
                ? Math.floor(data.cuda / 1000) +
                  "." +
                  Math.floor((data.cuda % 1000) / 10)
                : unknown}
            </dd>
          </dl>
          {(!data.cpuFiles || !data.gpuFiles) && (
            <p role="alert">
              {zh
                ? "运行文件缺失或与随包清单不符。请保留研究数据，修复安装后重开。"
                : "Some worker files are missing or do not match the installed inventory. Keep your studies and repair the installation."}
            </p>
          )}
          {data.gpu.map((g, i) => (
            <p key={i}>
              <strong>{g.model}</strong>
              <br />
              {zh ? "驱动" : "Driver"} {g.driver} ·{" "}
              {zh ? "可用显存" : "Free VRAM"} {g.freeMiB} / {g.totalMiB} MiB
            </p>
          ))}
          <p className="as-diagnostics-note">
            {data.gpu.length
              ? zh
                ? "显存来自 nvidia-smi 的瞬时读数。求解所需显存请看对应输入的 GPU 预检。"
                : "VRAM is a point-in-time nvidia-smi reading. Run GPU preflight for the specific study."
              : zh
                ? "未读取到 NVIDIA 驱动清单。请检查驱动和 GPU 预检。"
                : "Could not query NVIDIA devices. Check the driver and GPU preflight."}
          </p>
        </>
      )}
      {u.known && (
        <p>
          {zh ? "应用进程" : "Processes"} {u.processes} · CPU{" "}
          {(u.cpuMs / 1000).toFixed(1)} s ·{" "}
          {zh ? "工作集之和" : "Summed working sets"} {size(u.workingSet)}
        </p>
      )}
      {errors.length > 0 && (
        <p>
          {zh ? "最近错误" : "Recent errors"}
          <br />
          {errors.map((row) => (
            <code key={row.id}>
              {row.kind} · {row.reason || row.status}
              <br />
            </code>
          ))}
        </p>
      )}
    </div>
  );
}
