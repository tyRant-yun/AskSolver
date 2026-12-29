const resources = {
  disk: ["工作区磁盘空间", "Workspace disk space"],
  cpu: ["CPU 线程", "CPU threads"],
  ram: ["可用内存", "Available RAM"],
  commit: ["系统提交额度", "System commit"],
  "job-commit": ["应用提交额度", "Job commit"],
  "process-commit": ["进程提交额度", "Process commit"],
  ceiling: ["本次内存上限", "Memory limit"],
  reservation: ["其他任务预留后的内存", "Unreserved RAM"],
  vram: ["可用显存", "Available VRAM"],
};
export function desktopResourceMessage(raw: string, en: boolean) {
  const text = raw.replace(/^Error: /, "");
  if (text === "STORAGE_SAMPLE_FAILED")
    return en
      ? "Workspace space could not be measured. Check the folder and permissions."
      : "无法确认工作区可写空间，请检查目录和权限。";
  if (text === "导入文件未完整写入，请检查可用空间后重试")
    return en ? "Transfer did not finish. Check disk space and retry." : text;
  if (text === "导出未完成，请检查可用空间后重试")
    return en ? "Export did not finish. Check disk space and retry." : text;
  if (text === "导入已取消") return en ? "Import cancelled." : text;
  const m = /^RESOURCE_LIMIT ([a-z-]+) (\d{1,16}) (\d{1,16})$/.exec(text);
  if (!m) return;
  const [, kind, want, got] = m;
  if (kind === "sample")
    return en
      ? "Could not measure available resources. Check Diagnostics."
      : "无法确认设备或系统余量，请查看诊断。";
  if (!Object.hasOwn(resources, kind)) return;
  const label = resources[kind as keyof typeof resources][en ? 1 : 0];
  const format = (n: string) =>
    Number(n).toLocaleString(en ? "en" : "zh-CN") +
    (kind === "cpu" ? "" : " B");
  const hint =
    kind === "disk"
      ? en
        ? "Free space and try again."
        : "请释放空间后重试。"
      : kind === "cpu"
        ? en
          ? "Choose fewer threads or wait for other tasks."
          : "请减少线程或等其他任务结束。"
        : en
          ? "Close unused tasks and retry."
          : "请结束不用的任务后重试。";
  return en
    ? label +
        " requires " +
        format(want) +
        ", with " +
        format(got) +
        " available. " +
        hint
    : label +
        "不足。需要 " +
        format(want) +
        "，可用 " +
        format(got) +
        "。" +
        hint;
}
