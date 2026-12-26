import type { ArchivedStudyView } from "../../../contracts/solver/offline-turn-source";

export type FocusIssue =
  | "loading"
  | "read-error"
  | "raw"
  | "unsupported"
  | "panel"
  | "choose";
export const focusReasons: Record<FocusIssue, [string, string]> = {
  loading: ["正在读取所选节点。", "Reading the selected node."],
  "read-error": [
    "此节点未通过读取校验，未向 AI 提供数据。",
    "The node did not pass its read check; no data was shared with AI.",
  ],
  raw: [
    "历史 RLP 可以浏览，但内置 AI 不能直接查询。请打开已登记的关联研究，旧值档转存已退役。",
    "Legacy RLP can be browsed but cannot be queried directly by AI. Open a registered linked study; valued conversion is retired.",
  ],
  unsupported: [
    "此来源不能提供已验证的研究节点。请从研究库打开受支持的已登记研究。",
    "This source cannot supply a verified node. Open a supported registered study from the library.",
  ],
  panel: [
    "回到当前节点的策略页，或等待所选面板的读数就绪。",
    "Return to Strategy, or wait for the selected panel to finish reading.",
  ],
  choose: [
    "请打开一份研究并选择策略节点，不需要开启外部 MCP。",
    "Open a study and select a strategy node. External MCP access is not required.",
  ],
};
type LockView = Pick<ArchivedStudyView, "kind" | "publicBoard"> & {
  study: Pick<
    ArchivedStudyView["study"],
    "compactPosition" | "actions" | "absoluteReach" | "lockReference"
  >;
};
export function lockBlock(
  view: LockView | undefined,
  managedRuntime: boolean,
  pending: boolean,
  readError = false,
) {
  if (readError) return "read-error";
  if (pending) return "loading";
  if (!view || !managedRuntime || !view.study.compactPosition)
    return "unmanaged";
  if (![3, 4, 5].includes(view.publicBoard.length) || view.kind !== "decision") return "decision";
  if (view.study.actions.length < 2) return "forced";
  if (!(view.study.absoluteReach > 0)) return "unreachable";
  if (!view.study.lockReference || view.study.lockReference.policy === "unsupported") return "encoding";
  return undefined;
}
export const lockReasons = {
  "read-error": [
    "此处节点读取失败，请先重新打开能通过校验的研究，再重试锁定。",
    "The node could not be read. Reopen a verified study before locking.",
  ],
  loading: [
    "请等待节点读取与校验完成。",
    "Wait for the node to finish loading and verifying.",
  ],
  unmanaged: [
    "请从研究库打开已登记且受支持的研究；历史 GPU 原始策略不再转存旧值档。",
    "Open a supported managed study from the library. Legacy GPU policy conversion is retired.",
  ],
  decision: [
    "请沿行动线进入有至少两个合法动作的翻后决策。发牌和终局不是可锁定的决策。",
    "Follow the line to a postflop decision with at least two legal actions. Chance and terminal nodes cannot be locked.",
  ],
  forced: [
    "这里只有一个合法动作。请选择有多个动作的翻后决策。",
    "This node has only one legal action. Select a postflop decision with multiple actions.",
  ],
  unreachable: [
    "此节点在参考策略下不可达。请选择有正到达权重的翻后决策。",
    "This node is unreachable under the reference strategy. Choose a postflop decision with positive reach.",
  ],
  encoding: [
    "此档或当前街不支持锁定。完整策略档目前支持河牌决策；已派生锁定档暂不可再次锁定。",
    "Locking is unavailable for this archive or street. Complete strategy archives currently support river decisions; derived locked windows cannot be locked again yet.",
  ],
} as const;

export type ArchiveMode = "compact" | "standard" | "full";
const digest = /^[0-9a-f]{64}$/;
export function registeredStudy(result: unknown) {
  if (
    typeof result !== "object" ||
    !result ||
    !("study" in result) ||
    typeof result.study !== "string" ||
    !digest.test(result.study)
  )
    throw Error("未收到已登记研究档的有效回执。请从研究库核对，避免重复转存。");
  return result.study;
}
export function existingReduced(
  catalog: {
    entries?: Array<{
      available: boolean;
      trash?: boolean;
      receipt: {
        source: string;
        mode: string;
        sourceManifestSha256?: string;
        manifestSha256: string;
      };
    }>;
  },
  source: string,
  mode: ArchiveMode,
) {
  if (mode === "full") return undefined;
  return catalog.entries?.find(
    (x) =>
      x.available &&
      !x.trash &&
      x.receipt.source === "GPU" &&
      x.receipt.mode === mode &&
      x.receipt.sourceManifestSha256 === source &&
      digest.test(x.receipt.manifestSha256),
  )?.receipt.manifestSha256;
}
