import { z } from "zod";
import type { askAgent } from "../../contracts/research-agent.ts";
import { researchFocus } from "../../contracts/research.ts";
import {
  studyDigest,
  studyMeta,
  studyNode,
  studyRange,
} from "../../contracts/solver/offline-study.ts";
import { bindEvidence } from "./evidence.ts";

type Question = z.infer<typeof askAgent>;
type Action = "check" | "call" | "fold";
type Fact =
  | { kind: "pot" }
  | { kind: "combo-ev" | "combo-eq" }
  | { kind: "combo-frequency"; action: Action };
type Intent = { language: "zh" | "en"; fact: Fact };
const actionNames = new Map<string, Action>([
  ["过牌", "check"],
  ["check", "check"],
  ["跟注", "call"],
  ["call", "call"],
  ["弃牌", "fold"],
  ["fold", "fold"],
]);
const cnVerb = { check: "过牌", call: "跟注", fold: "弃牌" };

// Entire-question grammar, not a substring classifier. Anything involving
// another study, a hypothetical card/amount, rationale, advice, comparison,
// or multiple metrics remains a normal model turn.
export function localFactIntent(q: Question): Intent | undefined {
  if (
    q.config.researchBudget !== "auto" ||
    q.fixedReasoning ||
    q.resultJobId ||
    !q.focus ||
    q.selection
  )
    return;
  const normalized = q.question
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/[?!.。？！]+$/u, "")
    .trim();
  if (/\p{Script=Han}/u.test(normalized)) {
    const value = normalized.replace(/[ \t]+/g, "");
    const prefix = "(?:请问|请|麻烦|只查(?:看)?|只告诉我)?";
    const current = "(?:当前|这个|此)(?:节点|局面)?(?:的)?";
    const combination = "(?:当前选中|选中|当前)(?:的)?(?:组合|具体手牌)(?:的)?";
    const ending = "(?:是)?(?:多少|多大)(?:bb)?";
    if (new RegExp("^" + prefix + current + "底池" + ending + "$").test(value))
      return { language: "zh", fact: { kind: "pot" } };
    const metric = new RegExp(
      "^" + prefix + combination + "(ev|权益|eq)(?:是)?多少$",
    ).exec(value)?.[1];
    if (metric)
      return {
        language: "zh",
        fact: { kind: metric === "ev" ? "combo-ev" : "combo-eq" },
      };
    const action = actionNames.get(
      new RegExp(
        "^" +
          prefix +
          combination +
          "(过牌|跟注|弃牌)(?:的)?(?:概率|频率)(?:是)?多少$",
      ).exec(value)?.[1] ?? "",
    );
    if (action)
      return { language: "zh", fact: { kind: "combo-frequency", action } };
    return;
  }
  const value = normalized.replace(/['’]/g, "'").replace(/[ \t]+/g, " ");
  const pot =
    /^(?:please )?(?:(?:what is|what's) (?:the )?(?:current|this node's) pot(?: size)?(?: in bb)?|how (?:large|big) is the current pot|(?:just )?tell me the current pot(?: size)?)$/u;
  if (pot.test(value)) return { language: "en", fact: { kind: "pot" } };
  const match =
    /^(?:please )?(?:(?:what is|what's) (?:the )?|(?:just )?tell me the )(?:currently selected|selected|current) combo(?:'s)? (ev|equity|eq|(?:check|call|fold) (?:frequency|probability))$/u.exec(
      value,
    )?.[1];
  if (!match) return;
  if (match === "ev" || match === "eq" || match === "equity")
    return {
      language: "en",
      fact: { kind: match === "ev" ? "combo-ev" : "combo-eq" },
    };
  const action = actionNames.get(match.split(" ")[0]);
  if (action)
    return { language: "en", fact: { kind: "combo-frequency", action } };
}

const currentView = z.object({
  focus: researchFocus,
  revision: z.uuid(),
  node: studyNode.and(
    z.object({
      studyId: studyDigest,
      units: studyMeta.shape.units,
    }),
  ),
  facts: z.object({
    board: studyNode.shape.board,
    combo: studyRange.shape.rows.element.optional(),
  }),
});
const same = (left: unknown, right: unknown) =>
  JSON.stringify(left) === JSON.stringify(right);
const pair = (cards: string | undefined) =>
  cards?.match(/../g)?.sort().join("");
const usableFraction = (value: number | null | undefined): value is number =>
  value !== undefined && value !== null && value >= 0 && value <= 1;
const bb = (value: number) => value.toFixed(3) + " bb";
const pct = (value: number) => (100 * value).toFixed(3) + "%";

// Accept only the initial authoritative view receipt after its revision and
// identity are checked. Null or zero reach is not a zero probability or EV.
export function localFactAnswer(q: Question, raw: unknown, revision: string) {
  const intent = localFactIntent(q);
  if (!intent || !q.focus) return;
  const parsed = currentView.safeParse(raw);
  if (!parsed.success) return;
  const { node, focus, facts } = parsed.data;
  if (
    parsed.data.revision !== revision ||
    focus.studyId !== q.focus.studyId ||
    !same(focus.path, q.focus.path) ||
    focus.seat !== q.focus.seat ||
    focus.panel !== q.focus.panel ||
    pair(focus.combo) !== pair(q.focus.combo) ||
    focus.hand !== q.focus.hand ||
    !same(node.board, facts.board)
  )
    return;
  try {
    bindEvidence("view.current", {}, raw);
  } catch {
    return;
  }
  const { language, fact } = intent;
  const zh = language === "zh";
  const source = zh
    ? "本地存档 · 已核验数据（未调用模型）"
    : "Verified local archive data · No model call";
  const board = node.board.join(" ");
  if (fact.kind === "pot") {
    return zh
      ? source + "\n\n" + board + " · 提问时节点底池：" + bb(node.potBb)
      : source +
          "\n\n" +
          board +
          " · Pot at the question's node: " +
          bb(node.potBb);
  }
  const row = facts.combo;
  if (
    !focus.combo ||
    !row ||
    pair(row.combo) !== pair(focus.combo) ||
    row.blocked ||
    row.reach <= 0 ||
    row.jointMass <= 0 ||
    node.absoluteReach <= 0 ||
    node.kind !== "decision" ||
    node.actor !== focus.seat
  )
    return;
  let label: string, result: string;
  switch (fact.kind) {
    case "combo-ev":
      if (row.ev === null) return;
      label = zh ? "组合 EV" : "Combo EV";
      result = bb(row.ev);
      break;
    case "combo-eq":
      if (!usableFraction(row.eq)) return;
      label = zh ? "组合权益" : "Combo equity";
      result = pct(row.eq);
      break;
    case "combo-frequency": {
      const index = node.actions.indexOf(fact.action);
      if (
        index < 0 ||
        node.actions.lastIndexOf(fact.action) !== index ||
        !row.strategy ||
        row.strategy.length !== node.actions.length ||
        !row.strategy.every(usableFraction) ||
        Math.abs(row.strategy.reduce((sum, share) => sum + share, 0) - 1) > 1e-5
      )
        return;
      const probability = row.strategy[index];
      label = zh ? cnVerb[fact.action] + "频率" : fact.action + " frequency";
      result = pct(probability);
      break;
    }
  }
  const seat = focus.seat === 0 ? "OOP" : "IP";
  return (
    source +
    "\n\n" +
    board +
    " · " +
    seat +
    " " +
    row.combo +
    " · " +
    label +
    ": " +
    result
  );
}

// Without a bound view a request explicitly about "this node" cannot be satisfied
// by choosing a historical study or its root. Other research (including opening a
// named study or an explicit hypothetical) remains available without a current view.
export function unboundCurrentNode(q: Question): string | undefined {
  if (q.focus || q.resultJobId || q.selection) return;
  const s = q.question.normalize("NFKC").toLowerCase();
  if (/(?:刚才|回到|最初|上一|另一|档案|对比|比较|假设|如果|之前|打开|找回|恢复|为什么.*未|找不到|无法|not selected|can't|unavailable|previous|earlier|first study|compare|open |restore|suppose|what if)/i.test(s)) return;
  if (!/(?:这(?:个|一)节点|此节点|当前节点|当前选中(?:的)?组合|(?:this|current|selected) (?:node|combo))/i.test(s)) return;
  if (!/(?:怎么打|怎么选|怎么做|策略|频率|多少|哪(?:些|个|种)|下注|加注|弃牌|跟注|胜率|权益|\bev\b|range|how|should|strategy|frequency|bet|call|fold|equity|pot)/i.test(s)) return;
  return (q.uiLocale === "en" || (q.uiLocale === undefined && !/\p{Script=Han}/u.test(s)))
    ? "No current decision node is selected. Open the study, select the action node on the board, and ask again. I haven’t used an earlier study or substituted its root."
    : "还没有选中当前决策节点。请打开对应的研究档，在牌桌行动线上选中要看的节点，再问一次。我没有用上一份研究或根节点代替。";
}
