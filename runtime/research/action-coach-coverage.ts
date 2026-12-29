import {
  type ActionResponseQuery,
  actionResponseResult,
} from "../../contracts/research-action-response.ts";
import type { askAgent } from "../../contracts/research-agent.ts";
import { handClass } from "../../contracts/research-matrix.ts";
import { studyCombo } from "../../contracts/solver/offline-study.ts";
import type { ResearchReply } from "../../contracts/research.ts";
import { type z } from "zod";
import { coachReadIntent } from "./coach-wire-catalog.ts";
import { evidenceIdentity, sameImmutable } from "./turn-recovery.ts";
const valueCue =
  /(?:价值对象|薄价值|价值下注|更差.{0,12}跟(?:注)?|跟(?:注)?.{0,12}更差|差牌.{0,8}跟(?:注)?|worse.{0,18}call|calls?.{0,18}worse|thin value|value bet)/iu;
const allBets =
  /(?:每个下注(?:尺寸|档|尺度)|所有下注(?:尺寸|档|尺度)|各个下注(?:尺寸|档|尺度)|each (?:legal )?(?:bet|raise) size|all (?:legal )?(?:bet|raise) sizes)/iu;
const actualCue =
  /(?:实际下注(?:后|时)|实际下注路径|已发生的下注|actual selected bet|actual betting path|observed bet response)/iu;
const key = (s: string) => s.match(/../g)!.sort().join("");
const suits: Record<string, string> = {
  黑桃: "s", 红桃: "h", 红心: "h", 方块: "d", 方片: "d", 梅花: "c",
};
// Require an explicit hand cue so a runout or two blocker examples cannot
// silently replace the hand currently selected on the workbench.
function namedCards(question: string) {
  return question.replace(/([2-9TJQKA])([♠♥♦♣])\uFE0F?/gi,
    (_,r,s)=>r+"shdc"["♠♥♦♣".indexOf(s)]).replace(
    /(?:这手|那手|我拿着?|我手里是|换回)\s*(黑桃|红桃|红心|方块|方片|梅花)([2-9TJQKA])\s*(黑桃|红桃|红心|方块|方片|梅花)([2-9TJQKA])(?![A-Za-z0-9]|\s*(?:黑桃|红桃|红心|方块|方片|梅花)[2-9TJQKA])/giu,
    (_, a, r, b, s) => " " + r + suits[a] + s + suits[b],
  );
}
const equalTarget = (
  a: ActionResponseQuery["target"],
  b: ActionResponseQuery["target"],
) =>
  a.kind === "combo" && b.kind === "combo"
    ? key(a.combo) === key(b.combo)
    : a.kind === "hand" && b.kind === "hand" && a.hand === b.hand;
export function namedSubjects(question: string) {
  const physical = [
      ...namedCards(question).matchAll(
      /(?:^|[^A-Za-z0-9])((?:[2-9TJQKA][cdhs]){2})(?![A-Za-z0-9%])/giu,
    ),
  ]
    .map(
      (x) =>
        x[1][0].toUpperCase() +
        x[1][1].toLowerCase() +
        x[1][2].toUpperCase() +
        x[1][3].toLowerCase(),
    )
    .filter((x) => studyCombo.safeParse(x).success);
  const combos = [...new Set(physical.map(key))];
  const hands = [
    ...new Set(
      [
        ...namedCards(question).matchAll(
          /(?:^|[^A-Za-z0-9])([2-9TJQKA]{2}[so]?)(?![A-Za-z0-9]|\s*(?:[%％]|bb\b))/giu,
        ),
      ]
        .map(
          (x) => x[1].slice(0, 2).toUpperCase() + x[1].slice(2).toLowerCase(),
        )
        .map(h=>h.length===3 && !handClass.safeParse(h).success ? h[1]+h[0]+h[2] : h)
        .filter((x) => handClass.safeParse(x).success),
    ),
  ];
  return {combos, hands};
}
// An explicit navigation can name a primary hand and secondary suit
// variants. Keep the display target separate from the read-only comparison.
export function suitNavigation(q: Pick<z.infer<typeof askAgent>,"question"|"selection">) {
  if (q.selection || /别|不要|不用|无需|不想|不许|禁止|只读|do not|don't|never/iu.test(q.question)) return;
  const text = namedCards(q.question);
  const open = [...text.matchAll(/(?:点开|打开|调出|展示|切换到|\bopen\b|\bshow me\b)\s*((?:[2-9TJQKA][cdhs]){2})(?![A-Za-z0-9])/giu)];
  if (open.length !== 1) return;
  const primary = namedSubjects(open[0][1]).combos[0];
  const {combos} = namedSubjects(text);
  if (!primary || !combos.includes(primary) || combos.length<2 || combos.length>4) return;
  const family = (c:string) => c[0]+c[2]+(c[1]===c[3]?"s":"o");
  if (!combos.every(c=>family(c)===family(primary))) return;
  return {primary,combos};
}
// A pointer to a physical hand must never fall through to a whole-range
// value. "Selected range" or "selected study" alone is not a hand cue.
export const pointsToHand =
  /这手|这张|选中(?:的)?(?:这)?(?:手牌|组合|牌)|(?:this|selected)\s+(?:hand|combo|cards?)\b/iu;
export function specifiedTarget(
  q: z.infer<typeof askAgent>,
): ActionResponseQuery["target"] | undefined {
  if (q.selection?.combo) return { kind: "combo", combo: q.selection.combo };
  const {combos,hands}=namedSubjects(q.question);
  if (combos.length === 1) return { kind: "combo", combo: combos[0] };
  if (combos.length > 1) return;
  if (hands.length === 1) return { kind: "hand", hand: hands[0] };
  if (hands.length > 1) return;
  const pair = /这对([二两三四五六七八九十2-9TJQKA])/iu.exec(q.question);
  if (pair && q.focus?.combo) {
    const rank = "223456789T"["二两三四五六七八九十".indexOf(pair[1])] ?? pair[1].toUpperCase();
    const c = q.focus.combo;
    if (c[0] === rank && c[2] === rank) return {kind:"combo",combo:c};
    return;
  }
  // Deictic hand request is only grounded in the verified current selection.
  if (pointsToHand.test(q.question)) {
    if (q.focus?.combo) return { kind: "combo", combo: q.focus.combo };
    if (q.focus?.hand && handClass.safeParse(q.focus.hand).success)
      return { kind: "hand", hand: q.focus.hand };
  }
}
export function actionCoachNeed(
  q: z.infer<typeof askAgent>,
  evidence: unknown,
) {
  if (!valueCue.test(q.question) || coachReadIntent(q, evidence) !== "decision")
    return;
  const target = specifiedTarget(q),
    identity = evidenceIdentity(evidence);
  if (
    !target ||
    !identity ||
    identity.actor !== identity.seat ||
    (q.selection && q.selection.seat !== identity.seat)
  )
    return;
  return {
    target,
    identity,
    actions: identity.actions.filter((a) => /^(?:bet|raise)-to:/.test(a)),
    all: allBets.test(q.question),
    actual: actualCue.test(q.question),
  };
}
export type ActionCoachNeed = NonNullable<ReturnType<typeof actionCoachNeed>>;
export function checkActionCoachReceipt(
  n: ActionCoachNeed,
  q: ActionResponseQuery,
  result: ResearchReply,
  projectionComplete: boolean,
) {
  if (
    !equalTarget(n.target, q.target) ||
    q.studyId !== n.identity.studyId ||
    JSON.stringify(q.path) !== JSON.stringify(n.identity.path) ||
    q.seat !== n.identity.seat ||
    !n.actions.includes(q.action)
  )
    return { matches: false, code: "ACTION_RESPONSE_TARGET_MISMATCH" };
  if (!result.ok) return { matches: true, code: "ACTION_RESPONSE_READ_FAILED" };
  const parsed = actionResponseResult.safeParse(result.data);
  if (
    !parsed.success ||
    !sameImmutable(parsed.data.parent, n.identity) ||
    !equalTarget(parsed.data.query.target, n.target) ||
    parsed.data.query.action !== q.action
  )
    return { matches: true, code: "ACTION_RESPONSE_IDENTITY_MISMATCH" };
  if (!projectionComplete)
    return { matches: true, code: "ACTION_RESPONSE_PROJECTION_LIMIT" };
  if (parsed.data.status !== "complete-observed")
    return { matches: true, code: "ACTION_RESPONSE_INCOMPLETE" };
  if (n.actual && parsed.data.actualSelectedBet.expectedCompatibleMass === 0)
    return { matches: true, code: "ACTION_RESPONSE_NO_OBSERVED_BET" };
  return { matches: true, code: undefined };
}
export function actionCoachGapText(codes: string[], locale?: string) {
  if (!codes.length) return "";
  const en = locale === "en";
  const reasons = codes.map((c) =>
    c === "ACTION_RESPONSE_DISPLAY_SCOPE_CHANGED"
      ? en ? "the displayed physical target changed after value-response evidence was requested" : "展示的实体牌或节点已改变，原应对证据不是当前局面的证据"
    : c === "ACTION_RESPONSE_NO_LEGAL_BET"
      ? en
        ? "no legal bet/raise child is recorded at this node"
        : "此节点未记录合法下注/加注子节点"
      : c === "ACTION_RESPONSE_NO_OBSERVED_BET"
        ? en
          ? "this hand has no observed positive betting mass"
          : "该手牌实际下注路径没有正到达质量"
        : c === "ACTION_RESPONSE_PROJECTION_LIMIT"
          ? en
            ? "the full response evidence would exceed the input evidence budget"
            : "完整应对证据超出了上下文预算"
          : c === "ACTION_RESPONSE_INCOMPLETE"
            ? en
              ? "the archived conditional response has missing compatible mass or strategy"
              : "归档的条件应对范围缺少相容质量或策略"
            : en
              ? "the requested hand-conditioned response was not verified at the actual legal bet child"
              : "未核实指定手牌在实际合法下注子节点的条件应对证据",
  );
  return en
    ? `Evidence limitation: ${[...new Set(reasons)].join("; ")}. General value-betting principles remain possible, but do not establish which actual worse hands call or justify the specific strategy.`
    : `证据限制：${[...new Set(reasons)].join("；")}。可以解释一般价值下注原理，但不能确认这个实际节点中哪些更差手牌跟注，或据此断言具体策略原因。`;
}
