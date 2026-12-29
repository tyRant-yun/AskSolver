import { formatProbability } from "./probability-display";
import type { ProductLocale } from "../../../contracts/product-locale";
import {
  physicalFlopKey,
  type OfflineTurnCatalogEntry,
  type ArchivedStudyView,
  type OfflineTurnMenu,
} from "../../../contracts/solver/offline-turn-source";
import { actionLabel, type ActionSizeContext } from "./action-label";

type Study = ArchivedStudyView["study"];
export const flopKey = (entry: OfflineTurnCatalogEntry) =>
  physicalFlopKey(entry.board.slice(0, 3).join(""));
export function versionSummary(entries: OfflineTurnCatalogEntry[], locale: ProductLocale = "zh-CN") {
  if (locale === "en") return new Set(entries.map(flopKey)).size + " flops · " + entries.length + " versions";
  return (
    new Set(entries.map(flopKey)).size +
    " 个翻牌面 · " +
    entries.length +
    " 个版本"
  );
}

export const scopeLabel = (scope: Study["scope"]) =>
  scope === "complete-tree" ? "完整树" : "限定子树";

export function archiveNumber(
  value: number | null | undefined,
  unit = "",
  decimals = 3,
) {
  if (value == null || !Number.isFinite(value)) return "—";
  const rounded = Number(value.toFixed(decimals));
  return (
    (rounded === 0 && value !== 0 ? value.toPrecision(3) : rounded.toString()) +
    unit
  );
}

export function frequency(value: number | null | undefined) {
  return formatProbability(value,{allowAboveOne:true});
}

export const cardName = (card: string) =>
  card[0] + ({ c: "♣", d: "♦", h: "♥", s: "♠" }[card[1]] ?? card[1]);

export function lockAction(action: string, locale: ProductLocale = "zh-CN", context?: ActionSizeContext) {
  const [name, amount] = action.split(":");
  if (name === "bet-to" || name === "raise-to")
    return actionLabel(
      (name === "bet-to" ? "Bet" : "Raise") + "(" + amount + ")", context, locale,
    );
  return actionLabel(name.charAt(0).toUpperCase() + name.slice(1), undefined, locale);
}

export type RootMenu = {
  identity: string;
  context: ActionSizeContext;
  menu: (OfflineTurnMenu | Pick<OfflineTurnMenu, "action" | "index">)[];
};

export function lockPath(path: Study["path"], root?: RootMenu, locale: ProductLocale = "zh-CN") {
  if (!path.length) return locale === "en" ? "Root" : "根节点";
  return path
    .map((step, i) => {
      if (typeof step === "string") return cardName(step);
      const move = i === 0 && root?.menu.find((m) => m.index === step);
      if (move && root) {
        const seat =
          root.context.actor === null
            ? ""
            : root.context.actor === 0
              ? "OOP "
              : "IP ";
        return seat + actionLabel(move.action, root.context, locale);
      }
      if (locale === "en") return (i === 0 ? "Root action " : "Action ") + (step + 1);
      return (i === 0 ? "根菜单" : "动作菜单") + "第 " + (step + 1) + " 项";
    })
    .join(" → ");
}

export function availableDeals(menu: OfflineTurnMenu[], board: string[]) {
  const seen = new Set(board);
  return menu.flatMap(({ card, index, frequency }) => {
    if (!card || seen.has(card)) return [];
    seen.add(card);
    return [
      {
        card,
        index,
        allowed: frequency == null || frequency > 0,
        probability: frequency,
      },
    ];
  });
}
