import type { TurnPath } from "../../../contracts/solver/turn";
import type { OfflineTurnView } from "../../../contracts/solver/offline-turn-source";

export type SourcePosition = { path: TurnPath; board: string[]; seat: 0 | 1 };
type RouteView = Pick<
  OfflineTurnView,
  "kind" | "identity" | "key" | "path" | "publicBoard" | "nonterminalEv"
> & {
  study?: { path: (number | string)[] };
  menu?: { card?: string | null; index: number }[];
};
type Read = (path: string) => Promise<RouteView>;
export async function locateArchiveNode(
  study: string,
  from: SourcePosition,
  read: Read,
) {
  if (from.path.length > 24) throw Error("超出可核对的路径深度");
  const indices: number[] = [],
    physical: (string | number)[] = [];
  const inspect = async () => {
    const v = await read(indices.join("."));
    if (
      v.nonterminalEv !== "ARCHIVED" ||
      v.identity !== study ||
      v.key !== "study-" + study ||
      JSON.stringify(v.path) !== JSON.stringify(indices) ||
      JSON.stringify(v.study?.path) !== JSON.stringify(physical)
    )
      throw Error("归档节点与来源路径不匹配");
    return v;
  };
  // Decisions retain their source action index; chance nodes must map the actual
  // physical card, not the old ordinal. Only chance prefixes and the final node are read.
  for (const step of from.path) {
    if (step.kind === "action") {
      if (!Number.isSafeInteger(step.index) || step.index < 0)
        throw Error("无效动作");
      indices.push(step.index);
      physical.push(step.index);
    } else {
      const prefix = await inspect();
      const branches = prefix.menu?.filter((m) => m.card === step.card);
      if (prefix.kind !== "chance" || branches?.length !== 1)
        throw Error("未找到相同发牌分支");
      indices.push(branches[0].index);
      physical.push(step.card);
    }
  }
  const v = await inspect();
  if (JSON.stringify(v.publicBoard) !== JSON.stringify(from.board))
    throw Error("归档牌面与来源不匹配");
  return indices.join(".");
}
