import { z } from "zod";
import { operations, type ResearchReply } from "../../contracts/research.ts";
import { rangeAnalyzeResult } from "../../contracts/research-matrix.ts";
import { type HarnessNodeIdentity } from "../../contracts/research-harness.ts";
import { studyCombo } from "../../contracts/solver/offline-study.ts";
import { verifiedDefense } from "./coach-value-policy.ts";
import type { defenseRequest } from "./numeric-coach.ts";
import { displayInput, namedPotBet, resolveLine } from "./agent-line.ts";
import { projectPublicEvidence } from "./evidence-projection.ts";
import { evidenceIdentity, sameImmutable } from "./turn-recovery.ts";

// Provider shorthand only. No new operation on the research service or MCP.
// A single decision and one subject, never an arbitrary list of commands.
const range = operations["range.analyze"].shape;
const lineInput = z
  .strictObject({
    studyId: range.studyId,
    start: z
      .enum(["root", "current", "beforeBet"])
      .describe("root 从本档根还原；current 从提问位置继续。下注前底池 bb × 百分数即下注到额 cbb，必须核对实际菜单。当前面对下注，查对手这笔下注的构成用 beforeBet，path=[]、seat=对手、read=groups，最多 8 组，不估值不切屏。"),
    path: z
      .array(z.union([displayInput.shape.path.element, z.literal("IP:bet-pot"), z.string().regex(/^(OOP|IP):(bet|raise)$/)]))
      .max(24)
      .describe(
        displayInput.shape.path.description + " 过牌后他打满池直接传 IP:bet-pot，自动核对该节点实际底池与菜单。尺度未知可传 IP:bet 等，仅返回该步真实菜单，不前进。",
      ),
    seat: range.seat.describe("目标行动席 0=OOP，1=IP"),
    read: z
      .enum(["node", "combo", "contributions", "groups"])
      .describe("node 只查行动席真实策略菜单，不传手牌、分组或估值。"),
    combo: studyCombo.optional().describe("单手必填。contributions 同时查单手行动 EV 和终局构成。"),
    groups: range.groups.optional().describe("仅 groups 必填。沿用 range_analyze 筛选，清除单手选择。"),
    sampleLimit: range.sampleLimit,
    includeValues: range.includeValues.describe("combo 同时给目标范围频率和实体手牌策略。明确到额后问能否跟注或行动 EV 时传 true，按本轮权限查目标行动 EV。只要频率传 false。"),
    show: z
      .boolean()
      .optional()
      .describe("仅用户明确要求展示时为 true，按 read 打开 strategy/ev/composition。"),
  })
  .refine((q) =>
    q.read === "node"
      ? !q.combo && !q.groups && !q.includeValues && q.sampleLimit === undefined
      : q.read === "groups"
        ? !!q.groups && !q.combo
        : !!q.combo &&
          !q.groups &&
          q.sampleLimit === undefined &&
          !(q.read === "contributions" && q.includeValues === false),
  );

export const lineTool = {
  type: "function",
  function: {
    name: "line_read",
    description:
      "首选。一次按具名行动线核实真实菜单、发牌、目标和可用读数，按需展示并返回回执。不需预查能力、序号或另行展示。缺少到额先澄清，不替换尺寸。",
    parameters: z.toJSONSchema(lineInput),
  },
};

export const lineGuidance = `同一决策的单手、EV 构成或策略分组优先一次 line_read，直接提交已知行动线，不先逐步调用 node_inspect、capabilities_get。用提问时 studyId。原位的 contributionsAvailable 不代表后续节点，本工具会核实目标支持。明确整条线用 start=root，逐项写席位与动作（下注/加注为 cbb 到额），发牌写实体牌；只写到决策之前，不把正要分析的行动走掉。尺度不明而有多个选项只问缺的尺度，拒绝的路径不可换近似线。追问这里用 start=current,path=[]。当前面对下注问阻断或更大对子为何更少跟，先一起读取防守两类牌，再用 line_read(start=beforeBet,path=[],seat=对手,read=groups,show=false,includeValues=false) 一次核对最相关的两三个听牌、诈唬候选在这笔下注中的实际份额 betComposition，sampleLimit=2。不要把对手当当前行动席。只举有实质权重的例子，极少见的候选不作主因。例如从当前 OOP 过牌后看对手，用 start=current,path=["OOP:check"],seat=1,read=node 查对手的范围策略与各下注尺度，不带自己的手牌；明确问过牌后面对某注时，不先查对手。口述过牌后对方打满池，直接用 OOP:check、IP:bet-pot，按真实菜单换算，切勿猜金额。若有 defenseLine，直接一次提交其具名参数，仍由本机逐步核对。read=combo 同时返回目标 node.frequencies 和 hand.strategy，实体牌问权益、能否跟注或盈亏时在同一个 line_read 传 includeValues=true 查 hand.eq 和 hand.actionEv。明确问行动取舍且允许估值时一并核对。未给尺度则澄清，不猜到额。权限拒绝、缺值或等待超时不得换路径取值或重复同一请求，按已核实项说明缺口。read=contributions 传 combo 即含行动 EV；read=groups 传 groups，不带 combo，内部调用 range_analyze，仅明确问组内 EV/EQ 时用 includeValues=true。要求调出时同次传 show=true，内部完成 view_show，禁止再单独展示。只有 display.status=shown 才能说已打开；失败或未请求只解释已核实证据，不重试切屏。已有充分证据直接回答。其他任务仍可用细粒度工具。`;

// Do not let a generic model success message contradict a negative ACK.
// Keep independent explanation clauses when the model also reports UI success.
export function withoutDisplayClaims(answer: string) {
  const affirmative =
    /(?:已(?:经)?(?:帮你|为你|给你)?(?:成功)?(?:打开|调出|展开|切到|切换|显示|展示|定位)|(?:打开|调出|展示|切换到)了|\b(?:I(?:'ve| have)?(?: now)? (?:opened|displayed|shown|brought up|switched to)|(?:is|has been) (?:now )?(?:open(?!-)|opened|displayed|shown))\b)/iu;
  return answer
    .split(/(?<=[。！？\n，,])|(?<=[.!?])(?=\s)/u)
    .filter((part) => !affirmative.test(part))
    .join("")
    .trim();
}

type Read = (
  op: "node.inspect" | "combo.inspect" | "combo.contributions" | "range.analyze" | "view.show",
  input: unknown,
  scope?: "prior-bettor",
) => Promise<ResearchReply>;
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const key = (s?: string) => s?.match(/../g)?.sort().join("");
const mismatch = {
  ok: false as const,
  code: "EVIDENCE_MISMATCH",
  message: "位置、手牌或策略身份变化，请重新核对。",
};
const nodeFields = z.object({
  studyId: z.string(),
  gameId: z.string(),
  contextId: z.string(),
  path: range.path,
  board: z.string().array(),
  kind: z.string(),
  actor: range.seat.nullable(),
  actions: z.string().array(),
  frequencies: z.number().array().nullable().optional(),
  absoluteReach: z.number().optional(),
  potBb: z.number().optional(),
  weighting: z.string().optional(),
  reachBasis: z.string().optional(),
  sourceLineReach: z.number().nullable().optional(),
  units: z.unknown(),
  assessment: z.unknown(),
  harnessSourceQuality: z.string().optional(),
  reportCapabilities: z.object({ contributions: z.boolean(), evBreakdown: z.boolean() }).optional(),
});
const handFields = z.object({
  combo: studyCombo,
  seat: range.seat,
  jointMass: z.number().positive(),
  blocked: z.literal(false).optional(),
  strategy: z.number().array(),
  ev: z.number().nullable().optional(),
  actionEv: z.number().nullable().array().nullish(),
  eq: z.number().nullable().optional(),
  cardFacts: z.unknown(),
  comboMetricFacts: z.unknown(),
  presentationEvidence: z.unknown(),
});
const ackFields = z.object({
  status: z.literal("shown"),
  panel: z.string(),
  evidence: z.object({
    ...operations["combo.inspect"].shape,
    combo: studyCombo.optional(),
    hand: z.never().optional(),
  }),
  confirmedLine: z.string().array().optional(),
  referenceComparison: z.boolean().optional(),
});

// The line shorthand and individual tools both return this authenticated
// combo receipt. Count only the named child, never an earlier/current hand.
export function defenseReading(
  origin: HarnessNodeIdentity,
  request: NonNullable<ReturnType<typeof defenseRequest>>,
  data: unknown,
) {
  const id = evidenceIdentity(data, origin.seat);
  const result = handFields.extend({ node: nodeFields, confirmedLine: z.string().array() }).safeParse(data);
  if (!id || !result.success || !request.bet || id.studyId !== origin.studyId ||
      id.gameId !== origin.gameId || id.contextId !== origin.contextId || id.actor !== origin.seat ||
      id.archiveKind !== origin.archiveKind || id.scope !== origin.scope || id.encoding !== origin.encoding ||
      !equal(id.board,origin.board) || !equal(id.path.slice(0,-2),origin.path) ||
      id.path.length !== origin.path.length + 2 || !id.actions.includes("call")) return;
  const row = result.data;
  if (!equal(row.confirmedLine.slice(-2), ["OOP:check", "IP:" + request.bet]) ||
      key(row.combo) !== key(request.combo) || row.seat !== origin.seat ||
      !equal(row.node.path,id.path) || !equal(row.node.actions,id.actions) ||
      row.strategy.length !== id.actions.length) return;
  const rates = row.node.frequencies;
  return {
    range: !!rates && rates.length === id.actions.length &&
      rates.every(x => x >= 0 && x <= 1) && Math.abs(rates.reduce((a,b)=>a+b,0)-1) < 0.0001,
    actionEv: ["archived-ready", "fixed-policy-ready"].includes(id.valueAvailability) &&
      row.actionEv?.length === id.actions.length && row.actionEv.every(Number.isFinite),
  };
}

type LineReply =
  | Extract<ResearchReply, { ok: false }>
  | {
      ok: true;
      data: Record<string, unknown> & {
        display:
          | z.infer<typeof ackFields>
          | { status: "not-authorized" | "not-requested" | "not-shown"; code?: string };
      };
    };
async function resolveDecision(
  q: z.infer<typeof lineInput>,
  origin: HarnessNodeIdentity,
  initial: unknown,
  execute: Read,
) {
  const last = origin.path.at(-1);
  if (q.start === "beforeBet" &&
      (q.read !== "groups" || q.show || q.includeValues || q.path.length ||
       !q.groups || typeof last !== "number" ||
       origin.kind !== "decision" || origin.actor !== origin.seat ||
       !origin.actions.includes("call") || q.seat === origin.actor))
    return {ok:false as const,code:"INVALID_PATH",message:"须从当前面对下注的决策查询对手分组，不指定额外路径、估值或展示。"};
  const start = q.start === "beforeBet" ? origin.path.slice(0,-1) :
    q.start === "current" ? origin.path : [];
  if (start.length + q.path.length > 96)
    return { ok: false as const, code: "INVALID_PATH", message: "路径过长。" };
  const privateCards: string[] = q.combo?.match(/../g) ?? [];
  let parent: HarnessNodeIdentity | undefined;
  let parentPotBb: number | undefined;
  let facing: { action: string; frequency: number; identity: HarnessNodeIdentity } | undefined;
  const visit = async (at: { studyId: string; path: (number | string)[] }): Promise<ResearchReply> => {
    // A non-acting viewer can authenticate a parent menu but cannot supply
    // the other seat's target identity. Re-read the actual decision for it.
    const sameStart =
      equal(at.path, origin.path) &&
      (at.path.length < start.length + q.path.length || origin.seat === q.seat);
    const result = sameStart ? { ok: true as const, data: initial } : await execute("node.inspect", at);
    if (!result.ok) return result;
    const n = nodeFields.safeParse(result.data);
    const board = [...origin.rootBoard, ...at.path.filter((step) => typeof step === "string")];
    if (
      !n.success ||
      n.data.studyId !== origin.studyId ||
      n.data.gameId !== origin.gameId ||
      n.data.contextId !== origin.contextId ||
      !equal(n.data.path, at.path) ||
      !equal(n.data.board, board)
    )
      return mismatch;
    const next = namedPotBet(q.path[at.path.length - start.length] ?? "", n.data.potBb);
    if (next?.startsWith("IP:bet-to:") && at.path.length + 1 === start.length + q.path.length) {
      parent = evidenceIdentity(result.data, 1);
      parentPotBb = n.data.potBb;
      if (parent && (!equal(parent.actions, n.data.actions) || !equal(parent.path, at.path) ||
          !(n.data.absoluteReach && n.data.absoluteReach > 0))) return mismatch;
      const i = n.data.actions.indexOf(next.slice(3));
      const frequency = n.data.frequencies?.[i];
      if (parent && frequency != null && frequency >= 0 && frequency <= 1)
        facing = { action: next, frequency, identity: parent };
    }
    if (
      new Set([...board, ...privateCards]).size !== board.length + privateCards.length ||
      (n.data.kind === "chance" &&
        next?.length === 2 &&
        (board.includes(next) || privateCards.includes(next) || board.length >= 5))
    )
      return {
        ok: false as const,
        code: "INVALID_PATH",
        message: "公共牌或手牌重复、阻断或超出河牌。请核对实体牌。",
      };
    return result;
  };
  const line = await resolveLine(q.studyId, q.path, visit, start);
  if (!line.ok) return line;
  const at = { studyId: q.studyId, path: line.path };
  const target = await visit(at);
  if (!target.ok) return target;
  const node = nodeFields.parse(target.data);
  const id = evidenceIdentity(target.data);
  if (
    node.kind !== "decision" ||
    node.actor !== q.seat ||
    !(node.absoluteReach && node.absoluteReach > 0)
  )
    return {
      ok: false as const,
      code: "INVALID_PATH",
      message:
        "须指定可达决策的行动席。已确认 " +
        JSON.stringify(line.line) +
        "，" +
        node.kind +
        " actor=" +
        node.actor,
    };
  if (
    !id ||
    id.studyId !== origin.studyId ||
    id.gameId !== origin.gameId ||
    id.contextId !== origin.contextId ||
    id.archiveKind !== origin.archiveKind ||
    id.encoding !== origin.encoding ||
    id.scope !== origin.scope ||
    !equal(id.rootBoard, origin.rootBoard) ||
    !equal(id.path, at.path) ||
    !equal(id.board, node.board) ||
    !equal(id.actions, node.actions) ||
    id.seat !== q.seat ||
    id.actor !== q.seat
  )
    return mismatch;
  const bet = q.start === "beforeBet" && typeof last === "number" ? id.actions[last] : undefined;
  if (q.start === "beforeBet" && (!bet || !/^(?:bet|raise)-to:/.test(bet) ||
      id.actions.indexOf(bet) !== id.actions.lastIndexOf(bet) || !equal(id.board, origin.board)))
    return mismatch;
  return { ok: true as const, at, node, id, line, parent, parentPotBb, facing, bet };
}

export async function readDecisionLine(
  raw: string,
  origin: HarnessNodeIdentity,
  initial: unknown,
  execute: Read,
  {
    allowShow,
    showDefense, showHand, showGroups,
    allowGroupValues,
    requestedCombo,
    defense,
  }: {
    allowShow: boolean;
    showDefense?: boolean;
    showHand?: boolean;
    showGroups?: boolean;
    allowGroupValues: boolean;
    requestedCombo?: string;
    defense?: ReturnType<typeof defenseRequest>;
  },
): Promise<LineReply> {
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    /* invalid input below */
  }
  const parsed = lineInput.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      code: "INVALID_INPUT",
      message:
        "请检查 " + (parsed.error.issues[0]?.path.join(".") || "start、具名 path、行动 seat") + "。node 不传手牌，combo/contributions 只传实体 combo，groups 只传分组。",
    };
  const q = parsed.data;
  if (q.studyId !== origin.studyId)
    return {
      ok: false,
      code: "INFORMATION_RESTRICTED",
      message: "行动线只能使用提问时的研究。",
    };
  if (q.combo && requestedCombo && key(q.combo) !== key(requestedCombo))
    return { ok: false, code: "INVALID_INPUT", message: "单手查询必须与本轮指定的实体组合一致。" };
  const resolved = await resolveDecision(q, origin, initial, execute);
  if (!resolved.ok) return resolved;
  const { at, node, id, line } = resolved;
  const requested = { ...at, seat: q.seat };

  const matches = (data: unknown) => {
    const actual = evidenceIdentity(data, q.seat);
    return actual && sameImmutable(id, actual);
  };
  const evidence: Record<string, unknown> = {
    node: { ...node, identity: id },
    start: q.start,
    confirmedSteps: line.line,
  };
  const defending = defense && q.read === "combo";
  let panel: "strategy" | "composition" | "ev";
  if (q.read === "node") {
    panel = "strategy";
  } else if (q.read === "groups") {
    const groups = q.groups ?? [];
    const query = operations["range.analyze"].safeParse({
      ...requested,
      groups,
      includeValues: allowGroupValues && !!q.includeValues,
      sampleLimit: q.sampleLimit,
    });
    if (!query.success)
      return {
        ok: false,
        code: "INVALID_INPUT",
        message: "检查分组条件和唯一 id。",
      };
    const result = await execute("range.analyze", query.data, resolved.bet ? "prior-bettor" : undefined);
    if (!result.ok) return result;
    if (!matches(result.data)) return mismatch;
    if (resolved.bet) {
      const report = rangeAnalyzeResult.safeParse(result.data);
      if (!report.success || !equal(report.data.groups.map(g=>g.id),groups.map(g=>g.id))) return mismatch;
      const index = id.actions.indexOf(resolved.bet);
      // Divide the group's joint contribution by the verified actor's rate
      // for this exact action. Overlapping filters cannot supply a denominator.
      const rate = node.frequencies?.[index];
      const total = rate != null && rate > 0 && rate <= 1 ? rate : null;
      evidence.betComposition = {
        action: resolved.bet,
        observedBetFrequency: total,
        basis: "占档内这笔下注的联合到达质量，各组可重叠。未按任何具体防守手牌重新条件化，不能从该占比推算阻断效应的大小或因果。",
        groups: report.data.groups.map(g=>{
          const part = g.actions[index].observedRangeContribution;
          const ratio = total && part.state === "ready" ? part.value / total : null;
          return {id:g.id, shareOfObservedBet:ratio !== null && ratio <= 1 + 1e-6 ? Math.min(1,ratio) : null};
        }),
      };
    }
    if (q.includeValues && !allowGroupValues)
      evidence.values = "按本题授权和选牌范围，仅查分组策略，未请求分组 EV/EQ。";
    evidence.range = projectPublicEvidence(result.data, {
      maxBytes: 36000, sampleCards: true,
    }).data;
    panel = "composition";
  } else {
    const hand = { ...requested, combo: q.combo! };
    const parts = q.read === "contributions";
    if (defense && !verifiedDefense(origin, resolved.parent, id, defense.bet))
      return { ok: false, code: "INVALID_PATH", message: "请核对过牌后的准确下注到额，不用其他尺度或当前节点代替。" };
    if (defense?.potBb !== undefined && resolved.parentPotBb !== defense.potBb) return mismatch;
    if (defending && resolved.facing) evidence.facing = resolved.facing;
    const includeValues = defending
      ? defense.allowValues && (q.includeValues ?? defense.requireEv)
      : parts || !!q.includeValues;
    if (defending && !includeValues)
      evidence.values = "仅核实策略频率，未读取行动 EV。";
    let result = await execute("combo.inspect", { ...hand, includeValues });
    if (defending && includeValues && !result.ok &&
        ["POLICY_VALUE_UNAVAILABLE", "POLICY_VALUE_WAIT_EXPIRED", "POLICY_VALUE_RESOURCE_LIMIT", "POLICY_VALUE_TIMEOUT"].includes(result.code)) {
      evidence.values = { ...result, note: "行动 EV 未核实，仅查同一目标的策略。不要重试估值。" };
      result = await execute("combo.inspect", { ...hand, includeValues: false });
    }
    if (!result.ok) return result;
    if (!matches(result.data)) return mismatch;
    const reach = z
      .object({ combo: studyCombo, seat: range.seat, jointMass: z.literal(0), blocked: z.boolean() })
      .safeParse(result.data);
    if (reach.success && key(reach.data.combo) === key(q.combo) && reach.data.seat === q.seat)
      return {
        ok: false,
        code: reach.data.blocked ? "COMBO_BLOCKED" : "ZERO_REACH",
        message: reach.data.blocked ? "手牌与公共牌冲突。" : "此组合的相容联合到达为零，不能建议行动。",
      };
    const row = handFields.safeParse(result.data);
    if (
      !row.success ||
      key(row.data.combo) !== key(q.combo) ||
      row.data.seat !== q.seat ||
      row.data.strategy.length !== id.actions.length
    )
      return mismatch;
    const actual = evidenceIdentity(result.data)!;
    if (defending && includeValues && (!["archived-ready", "fixed-policy-ready"].includes(actual.valueAvailability) ||
        row.data.actionEv?.length !== id.actions.length || !row.data.actionEv.every(Number.isFinite)))
      evidence.values ??= { code: "VALUE_UNAVAILABLE", message: "行动 EV 不全，不得推算或补零。" };
    evidence.hand = { ...row.data, identity: actual };
    panel = parts ? "ev" : "strategy";
    if (parts) {
      // The contribution reader rechecks archive report support (including legacy archives).
      const sheet = await execute("combo.contributions", hand);
      if (!sheet.ok)
        return {
          ok: true,
          data: {
            ...evidence,
            contributions: sheet,
            display: { status: "not-shown", code: sheet.code },
          },
        };
      const data = sheet.data as {
        result: unknown;
        strategy: unknown;
        presentationEvidence?: unknown;
      };
      if (!matches(sheet.data) || !equal(data.strategy, row.data.strategy)) return mismatch;
      evidence.contributions = {
        result: data.result,
        presentationEvidence: data.presentationEvidence,
      };
    }
  }
  // Only an explicit user display request for this verified target can fill
  // an omitted show flag. A model-provided false stays read-only.
  const show = resolved.bet ? false : q.show ?? ((defending && showDefense) ||
    (q.read === "groups" && showGroups) ||
    (q.combo && requestedCombo && showHand && key(q.combo) === key(requestedCombo)));
  if (!show || !allowShow || resolved.bet)
    return {
      ok: true,
      data: {
        ...evidence,
        display: { status: show ? "not-authorized" : "not-requested" },
      },
    };
  const reply = await execute("view.show", {
    ...requested,
    panel,
    ...(q.combo ? { combo: q.combo } : {}),
  });
  const ack = reply.ok && ackFields.safeParse(reply.data);
  const screen = reply.ok
    ? evidenceIdentity(z.object({ screen: z.unknown() }).safeParse(reply.data).data?.screen, q.seat)
    : undefined;
  const confirmed =
    screen &&
    sameImmutable(id, screen) &&
    ack &&
    ack.success &&
    ack.data.panel === panel &&
    ack.data.evidence.studyId === at.studyId &&
    equal(ack.data.evidence.path, at.path) &&
    ack.data.evidence.seat === q.seat &&
    key(ack.data.evidence.combo) === key(q.combo);
  const display = confirmed
    ? ack.data
    : {
        status: "not-shown" as const,
        code: reply.ok ? "EVIDENCE_MISMATCH" : reply.code,
      };
  return { ok: true, data: { ...evidence, display } };
}
