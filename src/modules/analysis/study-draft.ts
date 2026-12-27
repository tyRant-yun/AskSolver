import { hasResidentJamAny, residentJamAny } from "../../../contracts/solver/resident-menus";
import { openingPercentList } from "./opening-percent";
import { z } from "zod";
import { streetMenuSchema } from "../../../contracts/solver/general-postflop.ts";
import {
  parseRange,
  effectiveRange,
  effectiveStudyRanges,
  studyBoard,
} from "./range-text.ts";
import { readPreflopTableContext } from "./preflop-table-context.ts";
import { centibb, parseRiverTree } from "./river-tree-draft.ts";
export const retiredTemplateNotice = "该研究模板已下线。请填写新局面或打开已保存的研究。";
export type StudyDraft = typeof initialStudyDraft;
export const initialStudyDraft = {
  name: "HU 河牌研究",
  preflopSource: "",
  preflopTableContext: "",
  maxSeconds: "30",
  maxIterations: "10000",
  targetQuality: "0.1",
  board: "2c 3d 7h 9s Jc",
  pot: "10",
  stack: "10",
  betPercent: "100",
  model: "explicit",
  streetMenus: {
    flop: [
      { bet: "50%", raise: "" },
      { bet: "50%", raise: "" },
    ],
    turn: [
      { bet: "50%", raise: "" },
      { bet: "50%", raise: "" },
    ],
    river: [
      { bet: "50%", raise: "" },
      { bet: "50%", raise: "" },
    ],
  },
  flopOop: "1",
  flopIp: "1",
  turnOop: "5",
  turnIp: "5",
  riverOop: "5",
  riverIp: "5",
  treeText: "下注 50%\n下注 100%\n过牌 > 下注 50%",
  oop: "AcAd:100\n5c4c:100",
  ip: "KhKd:100\n8c8d:100",
};

// Fresh spots require explicit physical inputs; retain the legacy model/menu defaults for older drafts.
export const newStudyDraft: typeof initialStudyDraft = {
  ...initialStudyDraft,
  name: "",
  oop: "",
  ip: "",
  board: "",
  pot: "",
  stack: "",
  model: "compressed",
  streetMenus: {
    flop: [
      { bet: "33%,75%", raise: "@2:2.5x" },
      { bet: "33%,75%", raise: "@2:2.5x" },
    ],
    turn: [
      { bet: "50%,100%", raise: "@2:2.5x" },
      { bet: "50%,100%", raise: "@2:2.5x" },
    ],
    river: [
      { bet: "50%,100%", raise: "@2:2.5x" },
      { bet: "50%,100%", raise: "@2:2.5x" },
    ],
  },
};

const text = z.string().max(100000);
export const studyDraftSchema = z
  .object({
    name: text,
    preflopSource: text,
    preflopTableContext: z
      .string()
      .max(512)
      .refine(
        (value) => value === "" || !!readPreflopTableContext(value),
        "无效翻前座位设定",
      ),
    maxSeconds: text,
    maxIterations: text,
    targetQuality: text,
    board: text,
    pot: text,
    stack: text,
    betPercent: text,
    model: z
      .string()
      .refine(
        (v) =>
          [
            "simple",
            "explicit",
            "turn",
            "flop",
            "flop-wide",
            "postflop",
            "general",
            "compressed",
          ].includes(v),
        "未知研究型号",
      ),
    streetMenus: z
      .object({
        flop: z.array(streetMenuSchema).length(2),
        turn: z.array(streetMenuSchema).length(2),
        river: z.array(streetMenuSchema).length(2),
      })
      .strict(),
    flopOop: text,
    flopIp: text,
    turnOop: text,
    turnIp: text,
    riverOop: text,
    riverIp: text,
    treeText: text,
    oop: text,
    ip: text,
  })
  .strict();
const savedDraftSchema = studyDraftSchema
  .omit({ streetMenus: true })
  .extend({ streetMenus: text })
  .partial()
  .strict();
/** Draft text may be temporarily invalid input; structure and JSON menus are always validated. */
export function restoreStudyDraft(draft: Record<string, string>) {
  savedDraftSchema.parse(draft);
  return studyDraftSchema.parse({
    ...initialStudyDraft,
    // A partial saved draft is not permission to invent missing ranges or a board.
    name: "", board: "", pot: "", stack: "", oop: "", ip: "",
    ...draft,
    streetMenus: draft.streetMenus
      ? JSON.parse(draft.streetMenus)
      : initialStudyDraft.streetMenus,
  });
}

export function sameStudyDraft(
  a: typeof initialStudyDraft,
  b: typeof initialStudyDraft,
) {
  const normalize = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(normalize);
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value)
          .sort(([x], [y]) => x.localeCompare(y))
          .map(([k, v]) => [k, normalize(v)]),
      );
    return value;
  };
  const range = (text: string, board: string) => {
    try {
      return effectiveRange(parseRange(text), studyBoard(board)).weights;
    } catch {
      return text;
    }
  };
  return (
    JSON.stringify(
      normalize({
        ...a,
        preflopSource: "",
        preflopTableContext: "",
        maxSeconds: "",
        maxIterations: "",
        targetQuality: "",
        oop: range(a.oop, a.board),
        ip: range(a.ip, a.board),
      }),
    ) ===
    JSON.stringify(
      normalize({
        ...b,
        preflopSource: "",
        preflopTableContext: "",
        maxSeconds: "",
        maxIterations: "",
        targetQuality: "",
        oop: range(b.oop, b.board),
        ip: range(b.ip, b.board),
      }),
    )
  );
}

// A zero cap hides the previous size in the editor so the user can restore
// it. Neither that size nor the editor's prefix is a legal engine action.
export function solverStreetMenus(draft: typeof initialStudyDraft, resident = false) {
  const seats = (pair: typeof draft.streetMenus.flop) => {
    const explicit = pair.some(s => hasResidentJamAny(s.bet) || hasResidentJamAny(s.raise));
    if (!resident && explicit) throw Error("GPU 任意层全下（jam-any）不能用于其他引擎。");
    return pair.map(({ bet, raise }) => {
      let lowered = raise;
      if (/^@0:/.test(raise)) {
        // Reject ambiguous/depth-specific jams before hiding cached ordinary
        // sizes. A hidden field in the editor is not permission to change a tree.
        if (resident && raise.slice(3).split(/[,，]/).some(t =>
          /jam|all-in/i.test(t) && t.trim() !== residentJamAny))
          throw Error("CUDA_UNSUPPORTED_RAISE");
        // The zero-cap editor retains disabled ordinary sizes for later editing.
        // Preserve the cap for both seats when any seat opts in, as well as any
        // independent jam; the worker must reject conflicting explicit caps.
        lowered = explicit ? "@0:" + raise.slice(3).split(/[,，]/)
          .map(t => t.trim()).filter(t => t === residentJamAny).join(",") : "";
      } else if (!explicit && /^@[1-4]:\s*$/.test(raise)) {
        lowered = "";
      }
      return {
        bet: resident && hasResidentJamAny(bet)
          ? bet.split(/[,，]/).map(t => openingPercentList(t.trim())).join(",")
          : openingPercentList(bet),
        raise: lowered,
      };
    });
  };
  return {
    flop: seats(draft.streetMenus.flop),
    turn: seats(draft.streetMenus.turn),
    river: seats(draft.streetMenus.river),
  };
}

/** Match what standalone saveCase would freeze, not how the draft was typed. */
export function sameFixedStudyInputs(
  saved: typeof initialStudyDraft,
  fixed: typeof initialStudyDraft,
) {
  const encode = (draft: typeof initialStudyDraft) => {
    const pot = centibb(draft.pot),
      stack = centibb(draft.stack);
    const { board, ranges } = effectiveStudyRanges(
      draft.oop,
      draft.ip,
      draft.board,
    );
    const bets = (a: string, b: string) => [centibb(a), centibb(b)];
    let sizing: unknown;
    switch (draft.model) {
      case "simple":
        if (!/^\d+(?:\.\d+)?$/.test(draft.betPercent))
          throw Error("Invalid bet percentage");
        sizing = Number(draft.betPercent);
        break;
      case "explicit":
        sizing = parseRiverTree(draft.treeText, pot, stack).lines;
        break;
      case "general":
      case "compressed":
        sizing = solverStreetMenus(draft);
        break;
      case "postflop":
        sizing = [
          parseRiverTree(draft.treeText, pot, stack).lines,
          board.length === 3 ? bets(draft.turnOop, draft.turnIp) : [0, 0],
          bets(draft.riverOop, draft.riverIp),
        ];
        break;
      case "flop":
      case "flop-wide":
        sizing = [
          bets(draft.flopOop, draft.flopIp),
          bets(draft.turnOop, draft.turnIp),
          bets(draft.riverOop, draft.riverIp),
        ];
        break;
      case "turn":
        sizing = [
          bets(draft.turnOop, draft.turnIp),
          bets(draft.riverOop, draft.riverIp),
        ];
        break;
      default:
        throw Error("Unknown model");
    }
    return JSON.stringify([
      draft.name,
      draft.model,
      board,
      pot,
      stack,
      sizing,
      ranges.map(({ weights }) =>
        Object.entries(weights).sort(([a], [b]) => a.localeCompare(b)),
      ),
    ]);
  };
  try {
    return encode(saved) === encode(fixed);
  } catch {
    return false;
  }
}
