import { practiceMenus } from "./practice-study-menu.ts";
import { newStudyDraft, studyDraftSchema } from "../analysis/study-draft.ts";
import { parseRiverTree } from "../analysis/river-tree-draft.ts";
import { draftFromWeights, type PracticeDraft } from "./practice-draft.ts";
import type { HistorySeed, HistoryStep } from "./history-record.ts";

function asEntry(input: Record<string, number>) {
  return draftFromWeights(
    Object.fromEntries(Object.entries(input).map(([c, w]) => [c, w * 10000])),
  );
}
export function studyFromHistory(seed: HistorySeed) {
  const stack = Math.min(...seed.stacksCbb),
    lines: string[] = [],
    prefix: string[] = [];
  let bet = false,
    capped = false;
  for (const action of seed.line) {
    if (action.kind === "raise") {
      if (action.toCbb > stack) capped = true;
      prefix.push(
        action.toCbb >= stack
          ? "全下"
          : (bet ? "加注至 " : "下注至 ") + action.toCbb / 100,
      );
      lines.push(prefix.join(" > "));
      if (action.toCbb >= stack) break;
      bet = true;
    } else if (action.kind === "check") prefix.push("过牌");
  }
  const suggested = !lines.length;
  if (suggested) {
    const to = Math.min(stack, Math.max(100, Math.round(seed.potCbb / 2)));
    const label = to === stack ? "全下" : "下注至 " + to / 100;
    lines.push(label, "过牌 > " + label);
  }
  const treeText = lines.join("\n");
  parseRiverTree(treeText, seed.potCbb, stack);
  const streetMenus = practiceMenus(seed, { suggestOpening: true });
  if (!streetMenus) return { studioDraft: undefined, capped, suggested };
  const studioDraft = studyDraftSchema.parse({
    ...newStudyDraft,
    name:
      "离桌估算 · " +
      seed.digest.slice(0, 8) +
      " · 第 " +
      (seed.decision + 1) +
      " 步 · 无抽水",
    board: seed.board.join(" "),
    pot: String(seed.potCbb / 100),
    stack: String(stack / 100),
    oop: asEntry(seed.ranges[0]).text,
    ip: asEntry(seed.ranges[1]).text,
    model: "compressed",
    streetMenus,
    treeText,
    turnOop: "0",
    turnIp: "0",
    riverOop: "0",
    riverIp: "0",
  });
  return { studioDraft, capped, suggested };
}
export function practiceFromHistory(seed: HistorySeed): PracticeDraft {
  return {
    board: seed.board.join(" "),
    pot: String(seed.potCbb / 100),
    stacks: [String(seed.stacksCbb[0] / 100), String(seed.stacksCbb[1] / 100)],
    sizes: ["50", "66", "75"],
    ranges: [asEntry(seed.ranges[0]), asEntry(seed.ranges[1])],
  };
}
export function keyDecision(step: HistoryStep) {
  return (
    step.seat === step.hero &&
    step.initial.seats.length === 2 &&
    step.street > 0
  );
}
