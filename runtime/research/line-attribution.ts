import { valuePolicy } from "./coach-value-policy.ts";
import { z } from "zod";
import {
  lineageQuery,
  lineageResult,
  type LineageQuery,
  type LineageResult,
} from "../../contracts/research-lineage.ts";
import { harnessNodeIdentity } from "../../contracts/research-harness.ts";
import { researchFocus, type ResearchReply } from "../../contracts/research.ts";

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const causal =
  /(?:为什么|为何|什么原因|怎么会|如何导致|导致|成因|解释|why|what causes?|how (?:did|does)|explain)/iu;
const rangeMetric =
  /(?:范围|权益|胜率|弃牌|频率|跟注|优势|阻断|reach|range|equity|\bEQ\b|fold|frequency|blocker|advantage)/iu;
const inLine =
  /(?:这(?:一)?条(?:行动)?\s*(?:line|线)|此(?:行动)?线|当前|这里|这个节点|该节点|前街|上一街|翻牌|转牌|河牌|之前.{0,8}行动|(?:this|current) (?:line|node|spot)|here|previous street|earlier action)/iu;
const seats = /(?=.*\bOOP\b)(?=.*\bIP\b)/iu;
const theoryOnly =
  /(?:只(?:讲|解释|谈|讨论|要).{0,8}理论|不要.{0,8}(?:读取|分析|查).{0,8}(?:档|数据|节点)|不(?:用|必|需要).{0,8}(?:查|读|追溯)|只讲原理|theory only|general theory only|no (?:solver|archive|tool) (?:data|reads?|calls?)|without (?:reading|using) (?:the )?(?:archive|solver)|(?:do not|don't) (?:use|read|inspect) (?:the )?(?:archive|solver|current node))/iu;
const otherScope =
  /(?:另(?:一)?(?:个|条|手)|别的(?:节点|牌面)|换(?:到|成|一张|个)|切换|对比.{0,8}(?:另一|其他)|another (?:node|study|line|board)|different (?:node|study|line|board)|switch to)/iu;
export function lineAttributionIntent(text: string) {
  const history =
    /(?:这(?:一)?条(?:行动)?\s*(?:line|线)|行动线|前街|上一街|前序|此前|之前.{0,8}行动|演变|this line|previous street|earlier action|along (?:this|the) line)/iu.test(
      text,
    );
  const rangeShift =
    /(?:权益.{0,8}(?:优势|高|低|差|变化)|范围.{0,8}(?:变化|变成|演变|收窄|被剔除)|range (?:advantage|changed|evolved)|equity (?:advantage|difference|changed|higher|lower))/iu.test(
      text,
    );
  return (
    causal.test(text) &&
    rangeMetric.test(text) &&
    (history ||
      (seats.test(text) && (inLine.test(text) || rangeShift)) ||
      (inLine.test(text) && rangeShift)) &&
    !theoryOnly.test(text) &&
    !otherScope.test(text)
  );
}
const view = z.object({
  focus: researchFocus,
  node: z.object({
    studyId: z.string(),
    gameId: z.string(),
    path: lineageQuery.shape.path,
    board: z.string().array(),
    harnessIdentity: harnessNodeIdentity,
  }),
});
export function lineAttributionPlan(
  q: {
    question: string;
    focus?: unknown;
    selection?: unknown;
    resultJobId?: unknown;
  },
  raw: unknown,
) {
  if (!lineAttributionIntent(q.question) || q.resultJobId || q.selection)
    return undefined;
  const f = researchFocus.safeParse(q.focus),
    v = view.safeParse(raw);
  if (!f.success || !v.success || !same(f.data, v.data.focus)) return;
  const i = v.data.node.harnessIdentity;
  if (
    i.studyId !== f.data.studyId ||
    i.gameId !== v.data.node.gameId ||
    !same(i.path, f.data.path) ||
    !same(i.board, v.data.node.board) ||
    v.data.node.studyId !== i.studyId ||
    !same(v.data.node.path, i.path) ||
    i.seat !== f.data.seat
  )
    return;
  // A selected visual hand must not silently narrow a whole-range question.
  const rules=valuePolicy(q.question);
  const needsEquity = rules.eq.eager && rules.eq.access==="on-demand" && /权益|胜率|equity|\bEQ\b/iu.test(q.question);
  return {
    identity: i,
    queries: ([0, 1] as const).map((seat) =>
      lineageQuery.parse({
        studyId: i.studyId,
        path: i.path,
        seat,
        target: { kind: "range" },
        ...(needsEquity && (i.valueAvailability==="stored-deferred"||i.archiveKind==="policy-lossless-1") ? {includeValues:true} : {}),
      }),
    ),
    needsEquity,
    needsFold: /弃牌|fold/iu.test(q.question),
    requiresEarlier: /前街|上一街|之前|previous street|earlier/iu.test(
      q.question,
    ),
  };
}
export type LinePlan = NonNullable<ReturnType<typeof lineAttributionPlan>>;
const samePosition = (i: LinePlan["identity"], j: LinePlan["identity"]) =>
  i.studyId === j.studyId &&
  i.gameId === j.gameId &&
  i.contextId === j.contextId &&
  i.scope === j.scope &&
  i.archiveKind === j.archiveKind &&
  i.encoding === j.encoding &&
  same(i.path, j.path) &&
  same(i.board, j.board) &&
  same(i.actions, j.actions) &&
  same(i.rootBoard, j.rootBoard) &&
  i.kind === j.kind &&
  i.actor === j.actor;
export function lineAttributionReceipt(
  plan: LinePlan,
  input: LineageQuery,
  result: ResearchReply,
): { data?: LineageResult; code?: string; retry: boolean } {
  if (!result.ok)
    return {
      code:
        result.code === "EVIDENCE_MISMATCH"
          ? "LINEAGE_IDENTITY_MISMATCH"
          : result.code === "RESEARCH_BUDGET_EXHAUSTED"
            ? "LINEAGE_READ_BUDGET"
            : "LINEAGE_READ_FAILED",
      retry: ![
        "EVIDENCE_MISMATCH",
        "INFORMATION_RESTRICTED",
        "INVALID_PATH",
        "RESEARCH_BUDGET_EXHAUSTED",
        "INVALID_INPUT",
      ].includes(result.code),
    };
  const p = lineageResult.safeParse(result.data);
  if (!p.success) return { code: "LINEAGE_IDENTITY_MISMATCH", retry: false };
  const r = p.data;
  if (
    r.studyId !== input.studyId ||
    r.seat !== input.seat ||
    r.gameId !== plan.identity.gameId ||
    !same(r.path, input.path) ||
    r.target.kind !== "range" ||
    !!r.includeValues !== !!input.includeValues ||
    r.steps.some((s, j) => !same(s.path, input.path.slice(0, j)))
  )
    return { code: "LINEAGE_IDENTITY_MISMATCH", retry: false };
  if (r.status !== "complete")
    return {
      data: r,
      code:
        r.stop === "archive-unavailable"
          ? "LINEAGE_ARCHIVE_UNAVAILABLE"
          : r.stop === "time-budget"
            ? "LINEAGE_TIME_BUDGET"
            : "LINEAGE_READ_BUDGET",
      retry: r.stop === "archive-unavailable",
    };
  if (
    !r.harnessIdentity ||
    !samePosition(plan.identity, r.harnessIdentity) ||
    r.harnessIdentity.seat !== input.seat ||
    r.steps.length !== input.path.length + 1 ||
    !same(r.steps.at(-1)?.board, plan.identity.board)
  )
    return { code: "LINEAGE_IDENTITY_MISMATCH", retry: false };
  if (!input.path.length)
    return { data: r, code: "LINEAGE_NO_ANCESTORS", retry: false };
  if (plan.requiresEarlier && r.rootStreet !== "flop")
    return { data: r, code: "LINEAGE_SCOPE_LIMIT", retry: false };
  if (
    r.steps.some(
      (s) =>
        s.rangeJointMass === 0 ||
        s.observedRangeCoverage == null ||
        s.observedRangeCoverage < 0.999999,
    )
  )
    return { data: r, code: "LINEAGE_COVERAGE_INCOMPLETE", retry: false };
  if(plan.needsEquity&&plan.identity.archiveKind==="policy-lossless-1"&&r.steps.some(s=>s.rangeEquity!==null&&s.rangeEquity!==undefined&&(!s.equityEvaluation||s.equityEvaluation.archiveSha256!==input.studyId)))return {data:r,code:"LINEAGE_IDENTITY_MISMATCH",retry:false};
  if (plan.needsEquity && r.steps.some((s) => s.rangeEquity == null))
    return { data: r, code: "LINEAGE_EQUITY_UNAVAILABLE", retry: false };
  if (
    plan.needsFold &&
    (plan.identity.actor === null ||
      (plan.identity.actor === input.seat &&
        !r.steps.at(-1)?.foldComposition?.matchesRecorded))
  )
    return { data: r, code: "LINEAGE_FOLD_EVIDENCE_UNAVAILABLE", retry: false };
  return { data: r, retry: false };
}
export function lineAttributionMissingText(
  locale: string | undefined,
  codes: string[],
) {
  if (!codes.length) return "";
  const en = locale === "en";
  const reason = (c: string) => {
    switch (c) {
      case "LINEAGE_NO_ANCESTORS":
      case "LINEAGE_SCOPE_LIMIT":
        return en
          ? "the archive does not contain the relevant preceding streets"
          : "当前档案不包含所问前序街或行动";
      case "LINEAGE_FOLD_EVIDENCE_UNAVAILABLE":
        return en
          ? "the current fold composition could not be reconciled to the recorded frequency"
          : "当前弃牌构成无法与已存总频率核对";
      case "LINEAGE_EQUITY_UNAVAILABLE":
        return en
          ? "earlier-street equity was not available"
          : "前序街的权益尚不可用";
      case "LINEAGE_COVERAGE_INCOMPLETE":
        return en
          ? "the observed range coverage is incomplete"
          : "已读取范围覆盖不完整";
      case "LINEAGE_IDENTITY_MISMATCH":
      case "LINEAGE_SCOPE_UNVERIFIED":
        return en
          ? "the requested line identity could not be verified"
          : "当前行动线身份未能核实";
      case "LINEAGE_READ_BUDGET":
      case "LINEAGE_TIME_BUDGET":
        return en
          ? "the local read/time budget was exhausted"
          : "本机读取或时间预算已到";
      default:
        return en
          ? "both sides' range history could not be read completely"
          : "双方范围历史未能完整读取";
    }
  };
  const detail = [...new Set(codes.map(reason))].join(en ? "; " : "；");
  return en
    ? `Evidence limitation: ${detail}. The following can explain general poker principles, but cannot establish why this line's actual equity or fold rate changed.`
    : `证据限制：${detail}。以下可解释一般德州原理，但不能确认这条实际行动线的权益或弃牌率为何变化。`;
}
export const attributionGuidance =
  "These prefetched completed queries are already authenticated; do not repeat their reads. For a current-line attribution question, distinguish observed changes along each authenticated street/action for BOTH seats from theoretical explanations. Use only matched study/path/game and reported denominators; recordedRangeActionFrequency is the archived actor-wide frequency, distinct from selected hand frequency. Representative leading classes are not a complete range. For folds, use foldComposition when matchesRecorded=true: nodeContribution is the share of all compatible joint mass folded by the class, withinClassFrequency is the conditional class fold rate. Do not imply that the six listed classes exhaust the range. A difference is not a controlled causal experiment. When complete is false, explicitly acknowledge the missing evidence and give only conditional theory or clearly labelled partial observations: do not assert that actual hand classes were removed or that this line has a verified cause. Missing equity or omitted range mass is unknown, not zero. The one-street MDF = pot/(pot+bet) is a simplified zero-equity bluff indifference heuristic, not a hard cap on actual folds in a multi-street equilibrium; pot odds, ranges, realization and future actions matter. Do not turn a 33% bet into a mandatory at-most-25%-fold rule.";
