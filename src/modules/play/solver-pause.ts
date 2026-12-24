import type { ProductLocale } from "../../i18n/catalog";

export type SolverPause = {
  sequence: number;
  generation: number;
  reason: string;
  detail: string;
  memory?: { estimatedBytes: number; budgetBytes: number };
};

export const solverPreviewNotice =
  "研究预览：当前版本尚不能稳定完成完整牌局，翻牌阶段可能超出计算能力；连续SNG策略覆盖也未完成。";

/** A fixed input cannot recover from a deterministic capacity/menu rejection. */
export const canRetrySolverPause = (pause: Pick<SolverPause, "reason">) =>
  !["memory-limit", "off-tree", "release-changed"].includes(pause.reason);

export function solverPauseDescription(
  pause: Pick<SolverPause, "reason" | "detail" | "memory">,
  locale: ProductLocale = "zh-CN",
) {
  if (pause.reason === "memory-limit") {
    const size = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
    if (locale === "en")
      return (
        (pause.memory
          ? `This hand’s full multistreet tree needs an estimated ${size(pause.memory.estimatedBytes)}; the live profile allows ${size(pause.memory.budgetBytes)}. `
          : "The full tree exceeds this live profile’s memory limit. ") +
        "Retrying with the same settings will not help. Stop this hand and keep its history. The research preview cannot reliably play every hand to completion."
      );
    return (
      (pause.memory
        ? `本手完整多街树预计需要 ${size(pause.memory.estimatedBytes)}，当前实时档上限为 ${size(pause.memory.budgetBytes)}。`
        : "本手完整多街树超过当前实时档的内存上限。") +
      "相同设置下重试仍会失败；请停止本手并保留牌谱。当前研究预览尚不能稳定完成完整牌局。"
    );
  }
  if (locale === "en" && pause.reason === "off-tree")
    return "This bet size is outside the fixed strategy tree. Stop this hand and keep its history; retrying will not add the size.";
  if (locale === "en" && pause.reason === "release-changed")
    return "This hand uses a different strategy version. Stop it and start a new practice session rather than mixing strategies.";
  if (pause.reason === "off-tree")
    return "实际下注尺寸不在本手固定策略中，相同设置下重试无法补全。请停止本手并保留牌谱。";
  if (pause.reason === "release-changed")
    return "本手策略版本与当前版本不同，无法混用新旧策略继续。请停止本手，再新建练习。";
  return pause.detail;
}
