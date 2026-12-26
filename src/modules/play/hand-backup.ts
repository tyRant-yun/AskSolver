import { gameCall } from "./client";

export const handImportLimit = 1_000_000;

export async function downloadHandBackup(filename: string, locale: string) {
  const backup = await gameCall("game_export");
  const blob = new Blob([JSON.stringify(backup)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);

  // The service response allowance (1 MiB) can exceed the file picker limit.
  if (blob.size > handImportLimit)
    return locale === "en"
      ? "This file exceeds the 1 MB import limit. Keep the original workspace."
      : "文件超过 1 MB，无法从练习页导入。请保留原工作区。";
  return locale === "en"
    ? "Hand history and review sources only. Save study drafts and range lines separately."
    : "仅含牌谱和复盘来源。研究草稿和范围行动线需单独保存。";
}
