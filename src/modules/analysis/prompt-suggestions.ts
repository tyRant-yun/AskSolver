import type { ProductLocale } from "../../i18n/catalog";
import { englishSuggestion } from "./prompt-suggestions-en";
import type { z } from "zod";
import type { tutorReply } from "../../../contracts/research-tutor";
import type { CardSelection, Outcome } from "../../../contracts/research-agent";
import type { Focus } from "./research-focus";
import { cardName } from "./archive-display";

export type PromptSuggestion = { id: string; label: string; prompt: string };
type Facts = Extract<z.infer<typeof tutorReply>, { ok: true }>["facts"];
export type SuggestionFacts = Pick<
  Facts,
  | "board"
  | "actor"
  | "actions"
  | "frequencies"
  | "hand"
  | "combo"
  | "ledgerFacts"
>;

type Context = {
  locale?: ProductLocale;
  focus: Focus | null;
  facts?: SuggestionFacts;
  attachment?: CardSelection;
  previous?: { question: string; scope?: string; outcome?: Outcome };
};
// UI-only identity, captured at send time. Labels, panel formatting, and
// assistant text cannot establish which node a previous question belonged to.
export function suggestionScope(
  focus: Focus | null,
  board?: string[],
  attachment?: CardSelection,
) {
  return JSON.stringify([
    focus && [
      focus.studyId,
      focus.path,
      focus.seat,
      focus.hand,
      focus.combo,
      board,
    ],
    attachment && [attachment.seat, attachment.board, attachment.combo],
  ]);
}

function askedAboutNextStreet(question: string, next: "转牌" | "河牌") {
  return (
    /which (?:turn|river) cards|(?:哪些|哪几张|哪张)出张|下一街.*(?:出张|发牌|公共牌)/.test(
      question,
    ) ||
    new RegExp(`(?:哪些|哪几张|哪张)${next}|${next}(?:出张|发牌)`).test(
      question,
    )
  );
}

const cardPattern = /^[AKQJT2-9][cdhs]$/;
const finite = (x: unknown): x is number =>
  typeof x === "number" && Number.isFinite(x);
const positive = (x: unknown) => finite(x) && x > 1e-6;
const moves = (values?: number[] | null) =>
  (values ?? []).filter(positive).length;
// Rank follow-ups only. Keep every probability in the actual strategy.
const meaningfulMix = (values?: number[] | null) =>
  moves(values) >= 2 && Math.max(...(values ?? [])) < 0.99;
function continuesFlopBet(facts: SuggestionFacts, focus: Focus) {
  const ledger = facts.ledgerFacts;
  if (
    facts.board.length !== 4 ||
    ledger?.status !== "verified" ||
    ledger.actor !== focus.seat ||
    ledger.history.length !== focus.path.length ||
    !ledger.history.every(
      (step, i) =>
        (step.kind === "deal" ? step.card : step.index) === focus.path[i],
    )
  )
    return false;
  const deal = ledger.history.findIndex((step) => step.kind === "deal");
  const bet = ledger.history[deal - 2],
    call = ledger.history[deal - 1];
  return (
    deal >= 2 &&
    focus.path[deal] === facts.board[3] &&
    bet?.kind === "action" &&
    bet.actor === focus.seat &&
    bet.action.startsWith("bet-to:") &&
    call?.kind === "action" &&
    call.actor !== focus.seat &&
    call.action === "call"
  );
}
const questionText = (s: string) =>
  s
    .trim()
    .replace(/[？?。！!，,\s]+/g, "")
    .toLowerCase();

function chancePair(focus: Focus, board: string[], outcome?: Outcome) {
  if (!outcome?.trace) return;
  const visual = outcome.visuals?.find(
    (v) =>
      v.kind === "chance" &&
      v.studyId === focus.studyId &&
      JSON.stringify(v.board) === JSON.stringify(board) &&
      JSON.stringify(v.path) === JSON.stringify(focus.path) &&
      outcome.trace?.events.some(
        (event) =>
          event.status === "ok" &&
          event.operation === "chance.report" &&
          !!event.receiptSha256 &&
          event.references.some(
            (ref) =>
              ref.studyId === focus.studyId &&
              JSON.stringify(ref.path) === JSON.stringify(focus.path),
          ),
      ),
  );
  if (visual?.kind !== "chance") return;
  const cards = visual.cards
    .filter((c) => cardPattern.test(c.card) && finite(c.probability))
    .sort((a, b) => b.probability! - a.probability!);
  const high = cards[0],
    low = cards.at(-1);
  if (
    high &&
    low &&
    high.card !== low.card &&
    high.probability! - low.probability! > 1e-5
  )
    return [cardName(high.card), cardName(low.card)] as const;
}

// Local, bounded recommendations. Facts must be supplied from the currently
// verified workbench snapshot; model prose never authorizes an inferred read.
export function suggestedPrompts({
  locale = "zh-CN",
  focus,
  facts,
  attachment,
  previous,
}: Context): PromptSuggestion[] {
  // Missing identity (e.g. a restored v1 notebook) is not evidence of a
  // duplicate. Keep the separately receipt-checked chance follow-up below.
  const prev =
    previous?.scope === suggestionScope(focus, facts?.board, attachment)
      ? previous.question
      : "";
  const result: PromptSuggestion[] = [];
  const add = (id: string, label: string, prompt: string) => {
    if (locale === "en") {
      [label, prompt] = englishSuggestion(id, {
        board: (facts?.board ?? []).map(cardName).join(" "),
        combo: focus?.combo?.match(/../g)?.map(cardName).join(""),
        hand: focus?.hand,
        mixed: meaningfulMix(facts?.combo?.strategy),
        pair:
          id === "chance-pair" && focus && facts
            ? chancePair(focus, facts.board, previous?.outcome)
            : undefined,
        next: facts?.board.length === 3 ? "turn" : "river",
      });
    }
    if (
      !result.some((p) => p.id === id) &&
      questionText(prev) !== questionText(prompt)
    )
      result.push({ id, label, prompt });
  };
  if (attachment) {
    add(
      "confirm-spot",
      "先把牌局情景确定好",
      "我已经选了牌，先和我确认位置、翻前行动、双方范围、底池和有效后手，再分析这个局面。",
    );
    add(
      "choose-range",
      "双方范围该怎么设？",
      "如何为我选的牌局设置双方范围？先问我还缺哪些翻前信息。",
    );
    return result;
  }
  if (!focus) {
    if (previous?.outcome) {
      add(
        "next-study",
        "下一步怎么研究？",
        "接下来我应该研究什么，才能把刚才的思路验证清楚？",
      );
      add(
        "limits",
        "这个结论有什么限制？",
        "刚才的结论在什么条件下成立？有哪些情况需要重新验证？",
      );
    } else {
      add(
        "find-study",
        "从本机解库挑一手",
        "本机有哪些研究档案可以学习？先列出来，由我选择一手。",
      );
      add(
        "size-theory",
        "如何选择下注尺度？",
        "翻后一般为什么会选择不同大小的下注？从牌面结构和双方范围讲讲。",
      );
      add(
        "mix-theory",
        "为什么会混合策略？",
        "为什么同一手牌有时下注、有时过牌？用德州理论讲讲判断思路。",
      );
    }
    return result;
  }
  if (
    !facts ||
    facts.board.length < 3 ||
    facts.board.length > 5 ||
    !facts.board.every((c) => cardPattern.test(c))
  ) {
    add(
      "verify-node",
      "先弄清当前局面",
      "帮我核对当前节点的牌面、双方范围和行动线，看看已经有哪些可以分析的数据。",
    );
    add(
      "study-path",
      "这里该怎么研究？",
      "这个局面我该从哪里开始分析？如果数据缺失，先告诉我。",
    );
    return result;
  }
  const street =
    facts.board.length === 3
      ? "翻牌"
      : facts.board.length === 4
        ? "转牌"
        : "河牌";
  const board = facts.board.map(cardName).join(" ");
  const current = "在 " + board + " " + street + "当前这条行动线上";
  const isActing = facts.actor === focus.seat;
  const combo =
    isActing &&
    focus.combo &&
    facts.combo &&
    !facts.combo.blocked &&
    positive(facts.combo.jointMass) &&
    moves(facts.combo.strategy)
      ? focus.combo.match(/../g)?.map(cardName).join("")
      : undefined;
  const sizeCount = new Set(
    facts.actions.filter((a) => /^(?:bet-to:|Bet\()/i.test(a)),
  ).size;
  const bothSizes = sizeCount >= 2;
  const hasCheck = facts.actions.some((a) => a.toLowerCase() === "check");
  const hasBet = sizeCount > 0;
  const pair = chancePair(focus, facts.board, previous?.outcome);
  if (pair && facts.board.length < 5) {
    add(
      "chance-pair",
      "这两张公共牌有什么不同？",
      "为什么 " +
        pair[0] +
        " 和 " +
        pair[1] +
        " 在这条行动线上的出张概率不同？双方到达范围有什么影响？",
    );
  }
  if (combo) {
    const strategy = facts.combo?.strategy;
    const mixed = meaningfulMix(strategy);
    if (
      strategy?.length === facts.actions.length &&
      strategy.every((p) => finite(p) && p >= 0 && p <= 1) &&
      Math.abs(strategy.reduce((sum, p) => sum + p, 0) - 1) < 1e-6 &&
      facts.actions.some(
        (a, i) => a.toLowerCase() === "check" && strategy[i] >= 0.99,
      ) &&
      facts.actions.some(
        (a, i) =>
          /^(?:bet-to:|Bet\()/i.test(a) && positive(facts.frequencies?.[i]),
      )
    ) {
      const barrel = continuesFlopBet(facts, focus);
      add(
        barrel ? "second-barrel" : "bet-candidates",
        barrel ? "那谁来打第二枪？" : "那哪些牌来下注？",
        current +
          "，看整个范围。哪些牌适合" +
          (barrel ? "打第二枪" : "下注") +
          "？按策略分组对比组内下注频率，举一手牌讲讲原因。",
      );
    }
    if (!(mixed && /mixed?|mix these|混合|混频/i.test(prev)))
      add(
        "combo-motive",
        combo + (mixed ? " 为什么混合？" : " 为什么这样打？"),
        current +
          "，我拿 " +
          combo +
          (mixed ? " 为什么会混合这几个动作？" : " 为什么主要选择这种打法？"),
      );
    if (
      (facts.combo?.actionEv ?? []).filter(finite).length >= 2 &&
      !/EV.*差|差.*EV|action EVs/i.test(prev)
    )
      add(
        "combo-ev",
        "几个动作 EV 差多少？",
        "我拿 " +
          combo +
          " 时，不同动作的 EV 差多少？接近的 EV 是否就意味着可以简化成一个动作？",
      );
  }
  if (
    facts.actor !== null &&
    facts.actions.length &&
    facts.frequencies?.some(positive)
  ) {
    if (bothSizes && !/大小注|下注尺度|small and large bets/i.test(prev))
      add(
        "size-roles",
        "大小注的分工是什么？",
        current +
          "，为什么有大小不同的下注？哪些牌更倾向于小注，哪些更适合大注？",
      );
    else if (
      hasCheck &&
      hasBet &&
      !/过牌.*下注|下注.*过牌|prefer checking/i.test(prev)
    )
      add(
        "check-bet",
        "哪些牌更愿意过牌？",
        current + "，哪些牌倾向过牌，哪些更愿意下注？为什么？",
      );
    else if (!combo)
      add(
        "action-motive",
        "为什么这样分配动作？",
        current + "，行动方为什么会选择这些动作？哪些牌型影响最大？",
      );
  }
  if (
    isActing &&
    !combo &&
    focus.hand &&
    facts.hand &&
    positive(facts.hand.jointMass) &&
    moves(facts.hand.frequencies)
  )
    add(
      "suit-compare",
      "同牌类花色有何差异？",
      "当前节点的 " +
        focus.hand +
        " 不同花色组合打法有什么差异？阻挡和后门牌会怎么影响选择？",
    );
  const next = facts.board.length === 3 ? "转牌" : "河牌";
  if (
    facts.board.length < 5 &&
    facts.actor !== null &&
    !askedAboutNextStreet(prev, next)
  ) {
    add(
      "next-street",
      "哪些" + next + "值得关注？",
      "如果这条行动线继续到" +
        next +
        "，哪些出张会改变双方策略？先看本档能否提供后续数据。",
    );
  }
  if (result.length === 0)
    add(
      "check-context",
      "这个节点还能看什么？",
      "当前节点有哪些可用数据？帮我选择一个适合继续分析的问题。",
    );
  const nextStreet = result.find((p) => p.id === "next-street");
  return nextStreet && result.indexOf(nextStreet) >= 3
    ? [...result.slice(0, 2), nextStreet]
    : result.slice(0, 3);
}

// Typeahead is an explicit completion button only, never inline replacement.
export function visibleSuggestions(items: PromptSuggestion[], draft: string) {
  if (!draft.trim()) return items;
  if (draft.length < 2 || draft.includes("\n")) return [];
  return items.filter(
    (p) => p.prompt.startsWith(draft) && p.prompt.length > draft.length,
  );
}
