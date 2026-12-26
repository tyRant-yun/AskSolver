import type { GameAction, HandView, ResearchSource } from "../play/domain";
import { initialStudyDraft } from "./study-draft";
import { rangeText } from "./range-text";
function draftRange(range: Record<string, number> | undefined) {
  if (!range) return "";
  return rangeText(
    Object.fromEntries(
      Object.entries(range).map(([card, w]) => [card, w * 10000]),
    ),
  );
}

export function practiceReplayUrl(handId: string, decision: number) {
  const params = new URLSearchParams({
    hand: handId,
    decision: String(decision),
  });
  return "/play?" + params;
}

export function practiceSeed(source: ResearchSource, hand: HandView) {
  const { root, snapshot } = source;
  const event = hand.events[source.sequence];
  if (
    !source.eligible ||
    !root ||
    root.stack <= 0 ||
    root.pot <= 0 ||
    root.heroPlayer === undefined ||
    !hand.complete ||
    hand.id !== source.handId ||
    hand.players !== 2 ||
    hand.sng ||
    snapshot.players !== 2 ||
    !event ||
    ![3, 4, 5].includes(root.board.length) ||
    event.street !== snapshot.street
  )
    throw Error("只可导入已完成的 HU 练习翻后决策。请返回原手重选。");
  const observed: GameAction[] = [...root.path, event];
  const prefix: string[] = [],
    lines: string[] = [];
  let wagered = false;
  for (const action of observed) {
    if (action.kind === "raise" && action.amount !== undefined) {
      const effectiveTo = Math.min(action.amount, root.stack);
      prefix.push(
        effectiveTo === root.stack
          ? "全下"
          : (wagered ? "加注至 " : "下注至 ") + effectiveTo / 100,
      );
      lines.push(prefix.join(" > "));
      if (effectiveTo === root.stack) break;
      wagered = true;
    } else {
      prefix.push(
        action.kind === "check"
          ? "过牌"
          : action.kind === "call"
            ? "跟注"
            : "弃牌",
      );
    }
  }
  return {
    draft: {
      ...initialStudyDraft,
      name:
        "第 " + snapshot.number + " 手 · 第 " + (source.sequence + 1) + " 步",
      board: root.board.join(" "),
      pot: String(root.pot / 100),
      stack: String(root.stack / 100),
      model: root.board.length === 5 ? "explicit" : "postflop",
      treeText: lines.join("\n"),
      turnOop: "0",
      turnIp: "0",
      riverOop: "0",
      riverIp: "0",
      oop: draftRange(source.practiceOrigin?.ranges?.[0]),
      ip: draftRange(source.practiceOrigin?.ranges?.[1]),
    },
    event,
  };
}
