import { comboHand, comboKey } from "../../../../src/modules/analysis/workbench-data.ts";
import { handClass } from "../../../../contracts/research-harness.ts";
import { studyCombo } from "../../../../contracts/solver/offline-study.ts";
import { noChart } from "../../../../contracts/research-composition.ts";
import type { Position } from "../../small-model-position.ts";
import { namedSubjects } from "../../action-coach-coverage.ts";
import { permitsNavigation } from "../planner.ts";

const suits: Record<string, string> = {
  黑桃: "s",
  红桃: "h",
  红心: "h",
  红杏: "h",
  方块: "d",
  方片: "d",
  方砖: "d",
  梅花: "c",
  草花: "c",
  "♠": "s",
  "♥": "h",
  "♦": "d",
  "♣": "c",
  spades: "s",
  hearts: "h",
  diamonds: "d",
  clubs: "c",
};
const ranks: Record<string, string> = {
  二: "2",
  两: "2",
  三: "3",
  四: "4",
  五: "5",
  六: "6",
  七: "7",
  八: "8",
  九: "9",
  十: "T",
  "10": "T",
};
const rank = (v: string) => ranks[v] ?? v.toUpperCase();
const suit = (v: string) => suits[v.toLowerCase()] ?? v.toLowerCase();
const r = "(10|[二两三四五六七八九十2-9TJQKA])";
const s = "(" + Object.keys(suits).join("|") + ")";
const distinct = (xs: string[]) => [...new Set(xs)];
export const physical = (a: string) => studyCombo.safeParse(a).success;
export const pair = (x: string): string[] => x.match(/../g) ?? [];
export function cardWords(question: string) {
  return question
    .normalize("NFKC")
    .replace(/\uFE0F/g, "")
    .replace(new RegExp(s + "\\s*" + r + "(?![a-z])", "giu"), (_, a, b) => rank(b) + suit(a))
    .replace(new RegExp(r + "\\s*(?:of\\s+)?" + s, "giu"), (_, a, b) => rank(a) + suit(b))
    .replace(/(?<![a-z0-9])(?:(?:10|[2-9TJQKA])[cdhs]){1,2}(?![a-z0-9])/gi, (x) =>
      x.replace(/(10|[2-9TJQKA])([cdhs])/gi, (_, a, b) => rank(a) + suit(b)),
    );
}

export type Targets = ReturnType<typeof resolveTargets>;
export function resolveTargets(question: string, p: Position) {
  const raw = cardWords(question);
  const { hands } = namedSubjects(raw);
  const cards = distinct(
    Array.from(raw.matchAll(/(?<![a-z0-9])((?:[2-9TJQKA][cdhs]){1,2})(?![a-z0-9])/g), (m) => m[1]),
  );
  const combos = cards.filter((x) => x.length === 4);
  const singles = cards.filter((x) => x.length === 2);
  const current = p.focus?.combo;
  let ambiguous = false;
  // A replacement is a transformation of a specific physical pair, never a
  // request for every holding of a rank. A pocket pair needs a disambiguator.
  if (current && p.id.kind === "decision") {
    const original = pair(current);
    const change = new RegExp(
      r + "\\s*(?:的花色)?\\s*(?:换成|换作|改成|改为|变成|换为|换到|改到|→|->|to)\\s*" + s,
      "giu",
    );
    for (const m of question.normalize("NFKC").matchAll(change)) {
      const hits = original.filter((c) => c[0] === rank(m[1]));
      if (hits.length !== 1) {
        ambiguous = true;
        continue;
      }
      combos.push(original.map((c) => (c === hits[0] ? c[0] + suit(m[2]) : c)).join(""));
    }
    if (singles.length && /换成|改成|改为|改到|replace|instead|switch .* to/i.test(raw)) {
      for (const card of singles.filter((c) => !original.includes(c))) {
        const hits = original.filter((c) => c[0] === card[0]);
        if (hits.length === 1) combos.push(original.map((c) => (c === hits[0] ? card : c)).join(""));
        else if (hits.length > 1) ambiguous = true;
      }
    }
  }
  const deals = p.id.kind === "chance" ? singles : [];
  const blocked = distinct([...combos.flatMap(pair), ...deals].filter((c) => p.id.board.includes(c)));
  const duplicate = combos.some((x) => pair(x)[0] === pair(x)[1]);
  const invalid = ambiguous || duplicate || blocked.length > 0 || combos.some((x) => !physical(x));
  return {
    combos: distinct(combos.filter(physical).map(comboKey)),
    hands: distinct(hands.filter((h) => handClass.safeParse(h).success)),
    deals,
    invalid,
    blocked,
    duplicate,
    ambiguous,
    current,
    hand: p.focus?.hand ?? (current ? comboHand(current) : undefined),
  };
}

export function allowsPanel(question: string) {
  if (noChart(question)) return false;
  const q = question
    .normalize("NFKC")
    .replace(
      /(?:不要|别)(?:挪|移|去|换|跳|切)(?:动|转)?(?:到|去)?(?:其他|别的|其它)(?:位置|节点|行动线)/gu,
      "",
    );
  if (
    /(?:不要|不必|不用|无需|禁止|不许|不想|(?<![区分性特个识差级])别|先别|不改变|只在回答|只读|只讲|只说|留在|无需跳转|don't|do not|never|stay here|only in|no display|without).{0,25}(?:开|跳|调|换|动|切|显示|展|图|页面|面板|报告|定位|show|navigat|switch|open|move|change)/iu.test(
      q,
    ) ||
    /只在回答|只读|不切屏|不动工作台|keep (?:the )?(?:view|screen)|inline only/iu.test(q)
  )
    return false;
  // Past navigation is context, not user consent. A comma after “我过了”
  // is not a second imperative. Require a separate explicit request.
  const recap =
    /(?:我|刚|已|已经|手动|自己|刚才).{0,16}(?:打开|切到|切换|跳转|点开|调出)|(?:have|already|I) (?:switched|opened|moved)/iu;
  const actualRequest =
    /(?:请|帮我|替我|给我|麻烦|能不能|能否|可以|把|再帮我).{0,28}(?:打开|切到|切换|跳转|调出|调到|定位到|摆出来|展示|点开|带我看|带我去)|(?:请|能否|帮我|给我|麻烦).{0,10}(?:show|open)/iu;
  if (recap.test(q) && !actualRequest.test(q)) return false;
  if (
    /(?:怎么|如何|在哪|哪里)(?:才|可以|能|才能)?(?:打开|切到|切换|找到|查看)/u.test(q) &&
    !actualRequest.test(q)
  )
    return false;
  return (
    permitsNavigation(q) ||
    /(?:页面|面板|报告|那张图|构成|图表|工作台).{0,12}(?:摆出来|放到眼前|放我面前|调出来|打开|切过去)/u.test(
      q,
    )
  );
}
export function targetProblem(t: Targets) {
  if (t.blocked.length) {
    return (
      t.blocked.join("、") +
      " 已在公共牌上，不能同时作为" +
      (t.deals.length ? "下一张公共牌" : "手牌") +
      "。请换一张未被占用的牌再比较。"
    );
  }
  if (t.duplicate) return "同一张实体牌不能用两次。请说明两张牌各自的花色。";
  if (t.ambiguous) return "无法唯一确定要替换哪张牌。请写出换好花色后的两张手牌。";
}

export function suitName(text: string) {
  return [...text.matchAll(new RegExp(s + "\\s*", "giu"))].map(
    (m) => [suit(m[1]), text.slice((m.index ?? 0) + m[0].length)] as const,
  );
}
