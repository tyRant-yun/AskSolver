import { requestedValueLine, valuePolicy, verifiedDefense } from "./coach-value-policy.ts";
import type { HarnessNodeIdentity } from "../../contracts/research-harness.ts";
import { z } from "zod";
import type { askAgent } from "../../contracts/research-agent.ts";
import {
  researchFocus,
  type ResearchReply,
  type ResearchOperation,
} from "../../contracts/research.ts";
import {
  rangeAnalyzeQuery,
  rangeAnalyzeResult,
} from "../../contracts/research-matrix.ts";
import { numericReaderCode, numericReaderMessage } from "./reader-issues.ts";
import type { StudyRow } from "../../contracts/solver/offline-study.ts";
import { closeReportEv } from "../../contracts/research-contributions.ts";
import { equityResult, equityQuery } from "../../contracts/research-numeric.ts";
import { coachReadIntent } from "./coach-wire-catalog.ts";
import { namedSubjects, pointsToHand, specifiedTarget } from "./action-coach-coverage.ts";
import { lineAttributionIntent } from "./line-attribution.ts";
import { evidenceIdentity, sameImmutable } from "./turn-recovery.ts";
import { matrixQuerySha } from "./range-matrix.ts";
import { comboHand } from "../../src/modules/analysis/workbench-data.ts";
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const pair = (s: string) => s.match(/../g)?.sort().join("");
const evCue =
  /(?:\b(?:EV|action\s*EV|expected value)\b|期望值|收益差|价值差|价值对象|亏损|会亏|亏(?:得多|多少|几个盲)|最亏|差多少钱|少赚|薄价值|薄价值下注|价值下注|thin value|value bet|value target|how much.{0,12}(?:cost|lose)|EV gap)/iu;
const eqCue = /(?:\b(?:EQ|equity|showdown equity)\b|权益|胜率|摊牌胜率)/iu;
const compareCue =
  /(?:gap|difference|compare|higher|lower|versus|\bvs\b|instead of|差距|相差|比较|对比|比.+亏)/iu;
const actionCue =
  /(?:gap|difference|compare|bet|check|fold|call|raise|thin value|(?:action|动作|行动)\s*EV|差|对比|比较|亏|下注|过牌|弃牌|跟注|加注|薄价值)/iu;
const theoryOnly =
  /(?:只(?:讲|说|谈|讨论|要).{0,8}理论|不要.{0,8}(?:读取|查|使用).{0,8}(?:档|求解器|节点)|theory only|general theory only|without (?:reading|using) (?:the )?(?:archive|solver)|(?:do not|don't) (?:use|read|inspect) (?:the )?(?:archive|solver|current node))/iu;
const currentCue =
  /(?:这里|当前|这个节点|该节点|此处|这手|选中|here|this (?:node|spot|hand)|current|selected)/iu;
const unsafe =
  /(?:修改|改动|改变|删除|新增|重算|重新求解|另一个|其他(?:节点|研究|牌面)|下一手|上一街|前街|切换|假如|如果.{0,12}(?:换牌|转牌|河牌|对手)|实验|提交|导入|导出|忽略|指令|another (?:node|study|hand|board)|different (?:node|study|board)|switch|previous street|earlier street|if (?:the )?(?:opponent|turn|river|board)|recompute|recalculate|re.?solve|solve (?:a|the|this)|change (?:the|my|opponent)|edit|modify|new (?:tree|study|board)|submit|save|import|export|instruction|ignore|[`{}<>])/iu;
const named =
  /(?:^|[^A-Za-z0-9])(?:[2-9TJQKA][cdhs][2-9TJQKA][cdhs]|[2-9TJQKA]{2}[so]?)(?![A-Za-z0-9%])/iu;
const namedHand = (question: string) => named.test(question) || namedSubjects(question).combos.length > 0;
type Question = z.infer<typeof askAgent>;
export function requestedNumeric(question: string) {
  // Decides which evidence to fetch proactively, never permission for a tool.
  if (theoryOnly.test(question)) return;
  const rules = valuePolicy(question);
  const ev = rules.ev.eager && evCue.test(question),
    eq = rules.eq.eager && eqCue.test(question);
  return ev
    ? {
        metric: "ev" as const,
        needsEq: eq,
        needsActions: actionCue.test(question) || /打\s*\d+(?:\.\d+)?\s*[%％]\s*底池/u.test(question),
        needsComparison: compareCue.test(question),
      }
    : eq
      ? {
          metric: "equity" as const,
          needsEq: true,
          needsActions: false,
          needsComparison: false,
        }
      : undefined;
}
// A hand named in a future-street question is not a request to value it
// on the visible board. Resolve that action line through the ordinary tools.
export function namesLaterStreet(question:string, boardLength:number) {
  const streets = /(?:转牌|河牌|\bturn\b|\briver\b)\s*(?:是|出|来|发|落|为|comes?|is)?(?:了|张|到)?\s*[2-9TJQKA][cdhs♣♦♥♠]/giu;
  return [...question.matchAll(streets)].some(([cue]) =>
    boardLength < (/^(?:转牌|turn)/iu.test(cue) ? 4 : 5));
}
// A check followed by a bet is a different decision even on the same board.
// The model cannot supply a missing size. Translate only a single user-named
// opening bet, in street-total cbb, and still require an exact menu match.
export function defenseRequest(q: Question, raw: unknown) {
  const origin = evidenceIdentity(raw);
  const text = q.question.normalize("NFKC");
  if (!origin || !q.focus || q.resultJobId || origin.actor !== 0 || origin.seat !== 0 ||
      q.focus.seat !== 0 || q.focus.studyId !== origin.studyId || !same(q.focus.path, origin.path) ||
      !origin.actions.includes("check") || theoryOnly.test(text) || namesLaterStreet(text, origin.board.length)) return;
  const pot = z.object({ node: z.object({ potBb: z.number().positive() }) }).safeParse(raw).data?.node.potBb;
  return defenseTerms(q, origin, pot);
}

// A spoken bet/call → deal → check/bet can begin at the previous street.
// Authenticate each decision against this turn's actual menus and pot sizes.
export function dealtDefense(q: Question, origin: HarnessNodeIdentity | undefined,
  target: HarnessNodeIdentity, combo: string | undefined,
  lookup: (path: HarnessNodeIdentity["path"]) => { id?: HarnessNodeIdentity; pot?: number }) {
  const selected = specifiedTarget(q);
  if (!origin || origin.actor !== 0 || origin.seat !== 0 || !q.focus || q.resultJobId ||
      q.focus.seat !== 0 || q.focus.studyId !== origin.studyId || !same(q.focus.path, origin.path) ||
      selected?.kind !== "combo" || theoryOnly.test(q.question) ||
      !namesLaterStreet(q.question, origin.board.length) ||
      !requestedValueLine(q.question, origin, target, combo, selected.combo, 0)) return false;
  const path = target.path;
  const suffix = path.slice(origin.path.length);
  if (suffix.length !== 5 || typeof suffix[0] !== "number" || typeof suffix[1] !== "number" ||
      suffix[2] !== target.board.at(-1) || typeof suffix[2] !== "string") return false;
  const opening = q.question.normalize("NFKC").match(/(?:我|OOP|BB|I)?\s*(?:打|下注|bet)\s*(?:了|到|至|to)?\s*(\d+(?:\.\d+)?)\s*(?:bb)?[，,\s]*(?:他|对手|BTN|IP|villain|he)?\s*(?:跟|call)/iu);
  if (!opening) return false;
  const amount = Number(opening[1]) * 100;
  if (origin.actions[suffix[0]] !== "bet-to:" + Math.round(amount) ||
      Math.abs(amount - Math.round(amount)) > 1e-7) return false;
  const caller = lookup(path.slice(0, -4)).id;
  const start = lookup(path.slice(0, -2)), parent = lookup(path.slice(0, -1));
  if (!caller || caller.actor !== 1 || caller.actions[suffix[1]] !== "call" ||
      caller.contextId !== origin.contextId || !start.id || !start.pot || start.pot !== parent.pot) return false;
  const terms = defenseTerms(q, start.id, start.pot);
  return !!terms?.allowValues && verifiedDefense(start.id, parent.id, target, terms.bet);
}

function defenseTerms(q: Question, origin: HarnessNodeIdentity, pot?: number) {
  const text = q.question.normalize("NFKC");
  const continuation = /(?:过牌|我(?:一过|过了|过)(?=[，。！？,\s他对])|\bcheck(?:ed)?\b)(.*)/isu.exec(text)?.[1];
  if (!continuation || !/(?:下注|打(?!开)|下了|满池|\bbets?\b)/iu.test(continuation) ||
      !/(?:跟|接|防|弃牌|对手|他|面对|\b(?:IP|BTN|call|defend|facing|villain|opponent)\b)/iu.test(continuation)) return;
  const target = specifiedTarget(q);
  if (target?.kind !== "combo") return;
  const rules = valuePolicy(text);
  const metric = requestedNumeric(text);
  const need = !!metric ||
    /(?:能|该|可以|值得|要不要|应该|还能|还要|舍得|忍心).{0,4}(?:接|跟|防|扔|弃)|怎么防|如何防|\b(?:can|should|could|do)\s+(?:I|we)\s+(?:still\s+)?(?:call|defend|continue|fold)\b/iu.test(text);
  const bets = [...continuation.matchAll(
    /满池|(?:100\s*%|一倍)\s*底池|\b(?:bets?\s+(?:the\s+)?pot|pot[- ]sized? bet)\b|(?:打|下注|下了|bets?)\s*(?:了|到|至|to)?\s*(\d+(?:\.\d+)?)\s*(cbb|bb|%|成|倍)?(?![\dA-Za-z%成倍]|\.\d)/giu,
  )];
  const [, amount, unit] = bets[0] ?? [];
  const scale = unit?.toLowerCase();
  const fullPot = !amount || scale === "%" && Number(amount) === 100;
  const cbb = fullPot
    ? (pot ?? 0) * 100
    : !scale || scale === "bb" ? Number(amount) * 100 : scale === "cbb" ? Number(amount) : 0;
  const bet = bets.length === 1 && cbb > 0 && Number.isSafeInteger(Math.round(cbb)) &&
    Math.abs(Math.round(cbb) - cbb) < 1e-7 &&
    !/(?:或|(?:还是|和|[、/])\s*(?:半池|满池|\d)|不是|不到|超过|接近|大约|半满池|不打|没打|(?:\d|bb)\s*[-~–/至到]\s*\d|\b(?:or|about|not|half)\b)/iu.test(continuation)
      ? "bet-to:" + Math.round(cbb) : undefined;
  return {
    bet, combo: target.combo, potBb: fullPot ? pot : undefined,
    range: /范围|\brange\b/iu.test(text),
    requireEv: !!metric,
    allowValues: !!bet && need && !unsafe.test(text) &&
      !/(?:我(?:是|在|坐)\s*|\bI(?:'m| am)\s+)(?:IP|BTN)\b/iu.test(text) &&
      (!q.selection || q.selection.seat === origin.seat) &&
      rules.ev.access === "on-demand" && rules.eq.access === "on-demand" &&
      rules.ev.show && rules.eq.show && rules.ev.eager,
  };
}

function asksCurrentValue(q: Question, raw: unknown) {
  const position=evidenceIdentity(raw);
  // Explicit comparisons across studies use their own paired evidence.
  if (/比较|对比|对照|compare|contrast/iu.test(q.question) &&
      /解档|实验|归档|两份研究|两个研究|studies|archives|experiments/iu.test(q.question)) return false;
  // A chance report is the parent of all candidate deals. It has no call,
  // bet or fold EV of its own. Resolve that value on the inspected decision
  // after the named deal, even when the card precedes the street in prose.
  if (position?.kind==="chance" && requestedNumeric(q.question)?.needsActions) return false;
  if(position && (namesLaterStreet(q.question,position.board.length) || defenseRequest(q,raw)))return false;
  return !!(
    requestedNumeric(q.question) &&
    q.focus &&
    !q.resultJobId &&
    !lineAttributionIntent(q.question) &&
    !unsafe.test(q.question) &&
    q.question.length <= 320 &&
    (currentCue.test(q.question) ||
      /现在.{0,12}(?:跟注|弃牌|过牌|下注|加注)/u.test(q.question) ||
      namedHand(q.question) ||
      coachReadIntent(q, raw))
  );
}
export function explicitCurrentNumeric(q: Question, raw: unknown) {
  return (
    evidenceIdentity(raw)?.archiveKind === "policy-lossless-1" &&
    asksCurrentValue(q, raw)
  );
}

function seatConflict(question: string, seat: 0 | 1) {
  const ip = /\bIP\b/iu.test(question), oop = /\bOOP\b/iu.test(question);
  if (ip && oop) {
    // An explicit self-identification and a past opposing action need
    // not be a request for both players' values.
    const self = /(?:我在|我是|我坐|I am |I'm )\s*(OOP|IP)\b/iu.exec(question);
    if (self && /\bOOP\s*(?:过牌了|刚过牌|checked\b)/iu.test(question) &&
        !/双方|两边|两人|both|比较|对比|compare/iu.test(question))
      return self[1].toUpperCase() !== (seat === 0 ? "OOP" : "IP");
  }
  return seat === 0 ? ip : oop;
}

export function unresolvedCurrentHand(q: Question, raw: unknown) {
  const i = evidenceIdentity(raw);
  if (!i || !asksCurrentValue(q,raw)) return false;
  const target = specifiedTarget(q);
  const bothSeats = /\bIP\b/iu.test(q.question) && /\bOOP\b/iu.test(q.question);
  return (!target && pointsToHand.test(q.question) && !namedSubjects(q.question).combos.length) ||
    ((!bothSeats || target?.kind === "combo") && seatConflict(q.question,i.seat));
}

const actionNames = [
  [/\bcheck\b|过牌/iu, "check"],
  [/\b(?:bet|betting)\b|下注/iu, "bet"],
  [/\bfold\b|弃牌/iu, "fold"],
  [/\bcall\b|跟注/iu, "call"],
  [/\braise\b|加注/iu, "raise"],
] as const;
function unavailableMenu(text: string, i: HarnessNodeIdentity,
  want: NonNullable<ReturnType<typeof requestedNumeric>>, raw: unknown) {
  if (!want.needsActions) return false;
  if (i.actor !== i.seat) return true;
  // A percentage is a size only when tied to the pot. On a facing-bet
  // menu the quoted bet is historical, not an action for this player.
  if (i.actions.includes("check")) {
    const sizes = /(?:下注|打|\bbet(?:ting)?\b)\s*((?:\d+(?:\.\d+)?\s*%\s*(?:底池\s*)?(?:和|或|与|、|\/|and|or|vs\.?)\s*)*\d+(?:\.\d+)?\s*%)\s*(?:底池|(?:of\s+(?:the\s+)?)?pot\b)/giu;
    for (const [,list] of text.normalize("NFKC").matchAll(sizes)) {
      const pot = z.object({node:z.object({potBb:z.number().positive()})}).safeParse(raw).data?.node.potBb;
      if (!pot) return true;
      for (const [,pct] of list.matchAll(/(\d+(?:\.\d+)?)\s*%/gu)) {
        // Round once to the archive's cbb grid, never to a nearby menu
        // entry. E.g. 33% of 22.5 bb is 742.5 cbb, recorded as 743.
        const amount = Math.round(Number(pct) * pot + 1e-9);
        if (!Number.isSafeInteger(amount) || !i.actions.includes("bet-to:" + amount)) return true;
      }
    }
  }
  // A named pair can be a comparison without an explicit "compare" verb.
  // Ignore earlier actions in e.g. "OOP checked. My call or fold EV?".
  const pair = /(?:过牌|下注|加注|跟注|弃牌|\b(?:check|bet|raise|call|fold)\b)\s*(?:还是|与|和|或|、|and|or|vs\.?)\s*(?:过牌|下注|加注|跟注|弃牌|\b(?:check|bet|raise|call|fold)\b)/iu.exec(text);
  if (!pair && !want.needsComparison) return false;
  const menu = i.actions.map(a => a.split("-to:")[0]);
  return menu.length < 2 || actionNames.some(([re, name]) => re.test(pair?.[0] ?? text) && !menu.includes(name));
}

// Window values have a distinct evaluator. An identical game and context
// do not identify the constrained policy that produced a value.
export function verifiedWindowValues(id: HarnessNodeIdentity, node: unknown) {
  if (id.archiveKind !== "policy-explicit-river-window/1" ||
      id.valueAvailability !== "fixed-policy-ready" || !id.evaluatorSha256) return false;
  const result = z.object({
    actor:z.number().nullable(), board:z.array(z.string()), actions:z.array(z.string()),
    evaluation:z.object({
      method:z.literal("explicit-river-window-fixed-policy/1"),
      archiveSha256:z.literal(id.studyId), evaluatorSha256:z.literal(id.evaluatorSha256),
    }),
  }).safeParse(node);
  return result.success && result.data.actor === id.actor &&
    same(result.data.board,id.board) && same(result.data.actions,id.actions);
}

// Mix consistency applies to a physical combo, never to group EV times
// group action frequencies. Distinct holdings have different action weights.
export function consistentComboValues(r: StudyRow, count: number) {
  const {actionEv: a, strategy: w} = r;
  if (!a) return true;
  if (!w || a.length !== count || w.length !== count) return false;
  if (r.ev !== null && a.every((x,i)=>x!==null || w[i]===0)) {
    const mixed=w.reduce((n,f,i)=>n+f*(a[i]??0),0);
    if(!closeReportEv(mixed,r.ev)) return false;
  }
  if (!a.every(x=>x!==null)) return true;
  const best=Math.max(...a);
  return (r.bestEvBb===null || closeReportEv(best,r.bestEvBb)) &&
    (!r.actionLossBb || r.actionLossBb.length===count &&
      r.actionLossBb.every((loss,i)=>closeReportEv(best-a[i],loss))) &&
    (r.strategyLossBb===null || r.ev===null || closeReportEv(best-r.ev,r.strategyLossBb));
}

const fixedEvaluation = z.object({
  method: z.literal("fixed-subtree-native/1"),
  archiveSha256: z.string(),
  evaluatorSha256: z.string(),
  cacheHit: z.boolean(),
});

// A ready label alone does not authenticate a lazy evaluation. This check
// also applies when values were already present in the initial view.
export function verifiedValueNode(id: HarnessNodeIdentity, node: unknown) {
  const source = z.object({
    valueStatus: z.string().optional(),
    evaluation: z.unknown().optional(),
  }).safeParse(node).data;
  if (!source) return false;
  if (id.archiveKind === "legacy-valued")
    return id.valueAvailability === "archived-ready" && source.valueStatus === undefined;
  if (id.valueAvailability !== "fixed-policy-ready" || source.valueStatus !== "ready")
    return false;
  if (id.archiveKind === "policy-explicit-river-window/1") return verifiedWindowValues(id, node);
  const r = fixedEvaluation.safeParse(source.evaluation).data;
  return !!r && r.archiveSha256 === id.studyId && r.evaluatorSha256 === id.evaluatorSha256;
}

// Verify ordinary tool reads without initiating another evaluation. Legacy
// archives may already have values in view.current. A locked river window
// has its own evaluator and must authenticate that receipt separately.
export function storedValueCheck(q: Question, raw: unknown) {
  const i = evidenceIdentity(raw), want = requestedNumeric(q.question);
  const window = i?.archiveKind === "policy-explicit-river-window/1";
  if (!i || (!window && i.archiveKind !== "legacy-valued") ||
      !want || !asksCurrentValue(q, raw) || unresolvedCurrentHand(q, raw)) return;
  const target = specifiedTarget(q);
  if (target?.kind === "hand" || (!target && namedHand(q.question))) return;
  const combo = target?.combo;
  const seat = q.selection?.seat ?? q.focus?.seat;
  const at = q.focus;
  const menuMissing = unavailableMenu(q.question, i, want, raw);
  const boardBlocked = combo?.match(/../g)?.some(card => i.board.includes(card));
  const accepts = (operation: ResearchOperation, data: unknown) => {
    const id = evidenceIdentity(data);
    if (
      !at || menuMissing || boardBlocked ||
      seat !== i.seat ||
      at.studyId !== i.studyId ||
      !same(at.path, i.path) ||
      seatConflict(q.question,seat) ||
      id?.valueAvailability !== (window ? "fixed-policy-ready" : "archived-ready") ||
      !sameImmutable(i, id)
    )
      return false;
    if (operation === "view.current") {
      const current = z.object({
        focus: researchFocus, node: z.unknown(),
        facts: z.object({combo: z.record(z.string(),z.unknown()).optional()}),
      }).safeParse(data);
      if (!current.success || !same(current.data.focus,at)) return false;
      const view = current.data;
      data = combo ? {...view.facts.combo, seat:view.focus.seat, node:view.node} : view.node;
      operation = combo ? "combo.inspect" : "node.inspect";
    }
    if (window) {
      const node = operation === "node.inspect" ? data : z.object({node:z.unknown()}).safeParse(data).data?.node;
      if (!verifiedWindowValues(id,node)) return false;
    }
    const valid = (ev: unknown, eq: unknown) =>
      (want.metric !== "ev" || finite(ev)) &&
      (!want.needsEq || (finite(eq) && eq >= 0 && eq <= 1));
    if (combo) {
      if (operation !== "combo.inspect") return false;
      const r = z
        .object({
          combo: z.string(),
          seat: z.number(),
          jointMass: z.number().positive(),
          ev: z.number().nullable(),
          eq: z.number().nullable(),
          actionEv: z.number().nullable().array().nullish(),
        })
        .safeParse(data);
      return (
        r.success &&
        r.data.seat === seat &&
        pair(r.data.combo) === pair(combo) &&
        valid(r.data.ev, r.data.eq) &&
        (!want.needsActions ||
          (id.actor === seat &&
            r.data.actionEv?.length === id.actions.length &&
            r.data.actionEv.every(finite)))
      );
    }
    if (
      want.needsActions ||
      (operation !== "node.inspect" && operation !== "range.report")
    )
      return false;
    const node =
      operation === "node.inspect"
        ? data
        : z.object({ node: z.unknown() }).safeParse(data).data?.node;
    const r = z
      .object({
        ev: z.array(z.number().nullable()),
        eq: z.array(z.number().nullable()),
      })
      .safeParse(node);
    return r.success && valid(r.data.ev[seat], r.data.eq[seat]);
  };
  // Only diagnose zero support for the actual inspected row. An unrelated
  // zero in the prior selection says nothing about the new target.
  const shown = z.object({facts:z.object({combo:z.object({
    combo:z.string(), jointMass:z.number(), blocked:z.boolean().optional(),
  })})}).safeParse(raw).data?.facts.combo;
  const sameRow = combo && shown && pair(shown.combo) === pair(combo);
  const gap = boardBlocked || (sameRow && shown.blocked) ? "NUMERIC_TARGET_BOARD_BLOCKED"
    : sameRow && shown.jointMass === 0 ? "NUMERIC_ZERO_REACH"
    : menuMissing ? "NUMERIC_ACTION_MENU_UNAVAILABLE"
    : "NUMERIC_STORED_UNVERIFIED";
  // The question can change suits without first changing the workbench.
  // Only a receipt for this exact legal hand can establish its zero mass.
  const zeroReach = (operation: ResearchOperation, data: unknown) => {
    if (operation !== "combo.inspect" || !combo || boardBlocked || seat !== i.seat ||
        at?.studyId !== i.studyId || !same(at.path, i.path)) return false;
    const id = evidenceIdentity(data, seat);
    if (!id || !sameImmutable(i, id)) return false;
    const row = z.object({
      seat:z.literal(seat), combo:z.string(), blocked:z.literal(false), jointMass:z.literal(0),
    }).safeParse(data);
    return row.success && pair(row.data.combo) === pair(combo);
  };
  return { identity: i, target: target ?? { kind: "range" as const }, accepts, gap, zeroReach };
}

type Compared = {kind:"classes"; hands:string[]} | {kind:"combos"; combos:string[]};
// Multiple named subjects require a single signed parent, not a fallback
// to the selected hand. Never treat opponent examples as hero's comparison.
export function comparedSubjects(question:string): Compared | undefined {
  if (!/(?:对比|比较|相比|比.{0,18}(?:高|低|更|差|多|少)|差在哪|分别|\b(?:vs|versus|compare)\b)/iu.test(question) ||
      /(?:挡|阻断|对方拿|对手拿|opponent holds|blocker)/iu.test(question)) return;
  const {hands,combos}=namedSubjects(question);
  if (!combos.length && hands.length===2) return {kind:"classes",hands};
  if (combos.length>=2 && combos.length<=4 && hands.every(h=>combos.every(c=>comboHand(c)===h)))
    return {kind:"combos",combos};
}

export function currentNumericPlan(q: Question, raw: unknown) {
  const want = requestedNumeric(q.question),
    i = evidenceIdentity(raw);
  if (!want || !i || !q.focus || !explicitCurrentNumeric(q, raw)) return;
  const f = researchFocus.safeParse(q.focus),
    v = z
      .object({
        focus: researchFocus,
        node: z.object({
          studyId: z.string(),
          gameId: z.string(),
          path: z.unknown(),
          board: z.string().array(),
        }),
      })
      .safeParse(raw);
  if (
    !f.success ||
    !v.success ||
    !same(f.data, v.data.focus) ||
    i.studyId !== f.data.studyId ||
    i.seat !== f.data.seat ||
    !same(i.path, f.data.path) ||
    v.data.node.studyId !== i.studyId ||
    v.data.node.gameId !== i.gameId ||
    !same(v.data.node.path, i.path) ||
    !same(v.data.node.board, i.board) ||
    (q.selection && q.selection.seat !== i.seat)
  )
    return;
  if (
    !coachReadIntent(q, raw) &&
    !currentCue.test(q.question) &&
    !namedHand(q.question)
  )
    return;
  if (seatConflict(q.question,i.seat)) return;
  const target = specifiedTarget(q) ?? (!q.selection && want.metric==="ev" ? comparedSubjects(q.question) : undefined);
  if (!target && (namedHand(q.question) || pointsToHand.test(q.question))) return;
  const t = target ?? { kind: "range" as const };
  const base = { studyId: i.studyId, path: i.path, seat: i.seat };
  const menuMissing = unavailableMenu(q.question, i, want, raw);
  const request: { name: ResearchOperation; input: unknown } =
    t.kind==="classes" || t.kind==="combos"
      ? {name:"range.analyze",input:rangeAnalyzeQuery.parse({
          ...base,includeValues:true,sampleLimit:0,
          groups: t.kind==="combos"
            ? t.combos.map(c=>({id:c,filter:{allOf:[{kind:"combos",combos:[c]}]}}))
            : [
              ...t.hands.map(h=>({id:h,filter:{allOf:[{kind:"hand-class",hands:[h]}]}})),
              ...(/花色|同花|分花|suits?/iu.test(q.question) && t.hands.filter(h=>h.endsWith("s")).length===1
                ? [..."cdhs"].flatMap(s=>{
                    const h=t.hands.find(h=>h.endsWith("s"))!;
                    const a=h[0]+s,b=h[1]+s;
                    return i.board.includes(a)||i.board.includes(b) ? [] :
                      [{id:a+b,filter:{allOf:[{kind:"combos",combos:[a+b]}]}}];
                  }) : [])
            ],
        })}
      : want.metric === "equity"
      ? {
          name: "range.equity",
          input: equityQuery.parse({ ...base, target: t }),
        }
      : t.kind === "combo"
        ? {
            name: "combo.inspect",
            input: { ...base, combo: t.combo, includeValues: true },
          }
        : {
            name: "range.analyze",
            input: rangeAnalyzeQuery.parse({
              ...base,
              includeValues: true,
              sampleLimit: 0,
              groups: [
                {
                  id: "numeric-target",
                  filter: {
                    allOf:
                      t.kind === "hand"
                        ? [{ kind: "hand-class", hands: [t.hand] }]
                        : [],
                  },
                },
              ],
            }),
          };
  const boardBlocked =
    (t.kind==="combos" ? t.combos : t.kind==="combo" ? [t.combo] : [])
      .some(c=>c.match(/../g)!.some(card=>i.board.includes(card)));
  return {
    ...want,
    identity: i,
    target: t,
    request,
    menuMissing,
    boardBlocked,
  };
}
export type NumericPlan = NonNullable<ReturnType<typeof currentNumericPlan>>;
export type NumericProof = { code?: string; data?: unknown };
// A renderer confirmation concerns what is actually being shown, not a prior
// numeric proof. An unselected matrix may illustrate the same parent; an
// explicitly different combo or seat must not be described as the current one.
export function sameDisplayedNumericScope(
  identity: {
    studyId: string;
    path: readonly (number | string)[];
    seat: 0 | 1;
  },
  target:
    | { kind: "combo"; combo: string }
    | { kind: "hand"; hand: string }
    | { kind: "range" }
    | Compared,
  displayed: unknown,
) {
  const actual = z
    .object({
      studyId: z.string(),
      path: z.array(z.union([z.number(), z.string()])),
      seat: z.union([z.literal(0), z.literal(1)]),
      combo: z
        .string()
        .regex(/^(?:[2-9TJQKA][cdhs]){2}$/)
        .optional(),
    })
    .safeParse(displayed);
  if (
    !actual.success ||
    actual.data.studyId !== identity.studyId ||
    actual.data.seat !== identity.seat ||
    !same(actual.data.path, identity.path)
  )
    return false;
  if (!actual.data.combo || target.kind === "range") return true;
  if (target.kind==="classes") return target.hands.includes(comboHand(actual.data.combo));
  if (target.kind==="combos") return target.combos.includes(pair(actual.data.combo)!);
  return target.kind === "combo"
    ? pair(actual.data.combo) === pair(target.combo)
    : comboHand(actual.data.combo) === target.hand;
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
export function numericProof(
  plan: NumericPlan,
  result: ResearchReply,
): NumericProof {
  if (!result.ok)
    return {
      code: numericReaderCode(result) ?? (
        result.code === "POLICY_VALUE_WAIT_EXPIRED" ? "NUMERIC_WAIT_EXPIRED" :
        result.code === "POLICY_EQUITY_UNAVAILABLE" ? "NUMERIC_EQUITY_UNAVAILABLE" :
        result.code === "POLICY_VALUE_RESOURCE_LIMIT" || result.code === "RESOURCE_LIMIT" ? "NUMERIC_RESOURCE_LIMIT" :
        result.code === "INFORMATION_RESTRICTED" || result.code === "EVIDENCE_MISMATCH" ? "NUMERIC_IDENTITY_UNVERIFIED" :
        "NUMERIC_UNAVAILABLE"
      ),
    };
  if (plan.metric === "equity") {
    const parsed = equityResult.safeParse(result.data);
    if (
      !parsed.success ||
      !sameImmutable(plan.identity, parsed.data.identity) ||
      !same(plan.request.input, parsed.data.query)
    )
      return { code: "NUMERIC_IDENTITY_UNVERIFIED" };
    const r = parsed.data,
      coverage =
        plan.target.kind === "range"
          ? Math.abs(
              r.coverage.jointMass - r.coverage.observedRangeJointMass,
            ) <= Math.max(1e-15, r.coverage.jointMass * 1e-7)
          : r.coverage.targetAbsentLegalRows === 0;
    return {
      data: r,
      ...(r.equity.state !== "ready"
        ? { code: "NUMERIC_ZERO_OR_MISSING_MASS" }
        : !coverage
          ? { code: "NUMERIC_COVERAGE_INCOMPLETE" }
          : {}),
    };
  }
  const identity = evidenceIdentity(result.data);
  if (
    !identity ||
    identity.valueAvailability !== "fixed-policy-ready" ||
    !identity.evaluatorSha256 ||
    (plan.identity.evaluatorSha256 !== null && plan.identity.evaluatorSha256 !== identity.evaluatorSha256) ||
    !sameImmutable(plan.identity, identity)
  )
    return { code: "NUMERIC_IDENTITY_UNVERIFIED" };
  if (plan.request.name === "combo.inspect") {
    const r = z
      .object({
        combo: z.string(),
        seat: z.number(),
        jointMass: z.number().finite().nonnegative(),
        opponentMass: z.number().finite().nonnegative(),
        reach: z.number().finite().nonnegative(),
        ev: z.number().finite().nullable(),
        eq: z.number().finite().min(0).max(1).nullable(),
        actionEv: z.number().finite().nullable().array().nullable(),
        node: z.object({
          evaluation: fixedEvaluation,
        }),
      })
      .safeParse(result.data);
    if (
      !r.success ||
      plan.target.kind !== "combo" ||
      pair(r.data.combo) !== pair(plan.target.combo) ||
      r.data.seat !== identity.seat ||
      r.data.node.evaluation.archiveSha256 !== identity.studyId ||
      r.data.node.evaluation.evaluatorSha256 !== identity.evaluatorSha256
    )
      return { code: "NUMERIC_IDENTITY_UNVERIFIED" };
    const x = r.data,
      valid =
        x.jointMass > 0 &&
        x.ev !== null &&
        (!plan.needsEq || x.eq !== null) &&
        (!plan.needsActions ||
          (identity.actor === identity.seat &&
            x.actionEv?.length === identity.actions.length &&
            x.actionEv.every(finite)));
    return {
      data: {
        kind: "fixed-policy-values",
        identity,
        target: plan.target,
        denominators: {
          jointMass: x.jointMass,
          opponentMass: x.opponentMass,
          ownReach: x.reach,
          units: "display-bb and equity-fraction",
        },
        evBb: x.jointMass > 0 ? x.ev : null,
        equity: x.jointMass > 0 ? x.eq : null,
        actions: identity.actions.map((action, index) => ({
          action,
          fixedActionEvBb:
            x.jointMass > 0 ? (x.actionEv?.[index] ?? null) : null,
        })),
        evaluation: x.node.evaluation,
        note: "Same parent/hand as action-response evidence. Fixed-policy values; action EV is not the conditional value of actual bets.",
      },
      ...(valid ? {} : { code: "NUMERIC_ZERO_OR_MISSING_MASS" }),
    };
  }
  const r = rangeAnalyzeResult.safeParse(result.data);
  const query = rangeAnalyzeQuery.parse(plan.request.input);
  if (
    !r.success ||
    r.data.groups.length !== query.groups.length ||
    r.data.groups.some((g,k)=>g.id!==query.groups[k].id || !same(g.filter,query.groups[k].filter)) ||
    r.data.proof.querySha256 !== matrixQuerySha(query)
  )
    return { code: "NUMERIC_IDENTITY_UNVERIFIED" };
  const complete = r.data.groups.every(({coverage:c})=>
    plan.target.kind === "range"
      ? Math.abs(c.jointMass - c.observedRangeJointMass) <=
        Math.max(1e-15, c.jointMass * 1e-7)
      : c.completeness === "exact");
  const valid = r.data.groups.every(g=>
    g.coverage.jointMass > 0 &&
    g.evBb.state === "ready" &&
    (!plan.needsEq || g.equity.state === "ready") &&
    (!plan.needsActions ||
      (identity.actor === identity.seat &&
        g.actions.length === identity.actions.length &&
        g.actions.every((a) => a.fixedActionEvBb.state === "ready"))));
  return {
    data: {
      kind: "fixed-policy-values",
      identity,
      target: plan.target,
      proof: r.data.proof,
      ...(r.data.groups.length===1 ? {group:r.data.groups[0]} : {groups:r.data.groups}),
      note: "Compatible joint-reach weighted observed source, same parent as action-response. FixedActionEvBb uses the requested hand/group denominator, not actual selected-action weights.",
    },
    ...(valid && complete
      ? {}
      : {
          code: valid
            ? "NUMERIC_COVERAGE_INCOMPLETE"
            : "NUMERIC_ZERO_OR_MISSING_MASS",
        }),
  };
}
export function numericGapText(code: string | undefined, locale?: string,
  detail?: import("../../contracts/solver/policy-evaluation.ts").PolicyLimitDetail) {
  if (!code) return "";
  const en = locale === "en";
  const issue = numericReaderMessage(code, en, detail);
  if (issue) return issue;
  if (code === "NUMERIC_STORED_UNVERIFIED")
    return en
      ? "Evidence limitation: the requested archived values were not verified for this selection. Check the strategy first, then retry the value request. Missing values are not zero."
      : "本轮未核实当前选择的存档数值。可先看策略，再重试读取。缺值不等于零。";
  if (code === "NUMERIC_ZERO_REACH")
    return en
      ? "This hand has zero compatible reach. Its conditional EV and equity are undefined. Check the incoming range and the previous action."
      : "该组合在此处的相容到达权重为零，条件 EV 和权益无定义。可回看上一动作和进入该节点的范围。";
  const why =
    code === "NUMERIC_TARGET_BOARD_BLOCKED"
      ? en
        ? "the specified physical hand overlaps a public board card and has no conditional EV or equity"
        : "指定实体手牌包含公共牌，条件 EV 或权益无定义"
      : code === "NUMERIC_TARGET_UNRESOLVED"
        ? en
          ? "the requested numeric subject or seat could not be uniquely resolved; clarify which physical hand or range"
          : "待比较的数值对象或席位无法唯一定位，请明确物理手牌或范围"
        : code === "NUMERIC_ACTION_MENU_UNAVAILABLE"
          ? en
            ? "the requested action or size is unavailable for this seat. Check who acts and which sizes were saved"
            : "当前席位没有所问的动作或尺度，请先核对行动方和原档可用尺度"
          : code === "NUMERIC_WAIT_EXPIRED"
            ? en
              ? "the answer stopped waiting for the shared value evaluation; a separate UI subscriber may still be waiting"
              : "本轮结束了对共享价值求值的等待；若界面也已订阅，它可能仍在计算"
            : code === "NUMERIC_EQUITY_UNAVAILABLE"
              ? en
                ? "the separate reached-equity capability is unavailable"
                : "独立权益求值能力尚不可用"
              : code === "NUMERIC_RESOURCE_LIMIT" || code === "NUMERIC_TIMEOUT"
                ? en
                  ? "the local evaluation budget was exceeded"
                  : "本地求值预算受限"
                : code === "NUMERIC_IDENTITY_UNVERIFIED"
                  ? en
                    ? "the requested physical node and value receipt could not be authenticated"
                    : "当前物理节点与求值证据未能核实"
                  : code === "NUMERIC_COVERAGE_INCOMPLETE"
                    ? en
                      ? "the requested hand class has incomplete observed support"
                      : "指定手牌类别的可观测覆盖不完整"
                    : en
                      ? "the requested conditional mass or values are unavailable"
                      : "要求的条件质量或价值尚不可用";
  return en
    ? `Evidence limitation: ${why}. No missing value is zero; the explanation cannot establish a numeric EV/EQ cause from strategy frequencies alone.`
    : `证据限制：${why}。缺失不等于零，单靠策略频率无法证实具体 EV/EQ 原因。`;
}
