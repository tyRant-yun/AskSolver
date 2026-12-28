import { z } from "zod";
import { operations, type ResearchReply } from "../../contracts/research.ts";
import { type HarnessNodeIdentity } from "../../contracts/research-harness.ts";
import { studyCombo } from "../../contracts/solver/offline-study.ts";
import { displayInput, resolveLine } from "./agent-line.ts";
import { projectPublicEvidence } from "./evidence-projection.ts";
import { evidenceIdentity, sameImmutable } from "./turn-recovery.ts";

// Provider shorthand only. No new operation on the research service or MCP.
// A single decision and one subject, never an arbitrary list of commands.
const range = operations["range.analyze"].shape;
const lineInput = z
  .strictObject({
    studyId: range.studyId,
    start: z
      .enum(["root", "current"])
      .describe("root 从本档根按口述还原；current 从本次提问位置继续，原位追问 path=[]。"),
    path: z
      .array(z.union([displayInput.shape.path.element, z.string().regex(/^(OOP|IP):(bet|raise)$/)]))
      .max(24)
      .describe(
        displayInput.shape.path.description + " 尺度未知可传 IP:bet 等，仅返回该步真实菜单，不前进。",
      ),
    seat: range.seat.describe("目标行动席 0=OOP，1=IP"),
    read: z
      .enum(["node", "combo", "contributions", "groups"])
      .describe("node 只查行动席真实策略菜单，不传手牌、分组或估值。"),
    combo: studyCombo.optional().describe("单手必填。contributions 同时查单手行动 EV 和终局构成。"),
    groups: range.groups.optional().describe("仅 groups 必填。沿用 range_analyze 筛选，清除单手选择。"),
    sampleLimit: range.sampleLimit,
    includeValues: range.includeValues,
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

export const lineGuidance = `同一决策的单手、EV 构成或策略分组优先一次 line_read，直接提交已知行动线，不先逐步调用 node_inspect、capabilities_get。用提问时 studyId。原位的 contributionsAvailable 不代表后续节点，本工具会核实目标支持。明确整条线用 start=root，逐项写席位与动作（下注/加注为 cbb 到额），发牌写实体牌；只写到决策之前，不把正要分析的行动走掉。尺度不明而有多个选项只问缺的尺度，拒绝的路径不可换近似线。追问这里用 start=current,path=[]。例如从当前 OOP 过牌后看对手，用 start=current,path=["OOP:check"],seat=1,read=node 查对手的范围策略与各下注尺度，不带自己的手牌；若再问自己面对哪档下注且有多档，先问尺度，明确后再追加 IP:bet-to:实际到额、切回 seat=0。read=contributions 传 combo 即含行动 EV；read=groups 传 groups，不带 combo，内部调用 range_analyze，仅明确问组内 EV/EQ 时用 includeValues=true。要求调出时同次传 show=true，内部完成 view_show，禁止再单独展示。只有 display.status=shown 才能说已打开；失败或未请求只解释已核实证据，不重试切屏。已有充分证据直接回答。其他任务仍可用细粒度工具。`;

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
  const start = q.start === "current" ? origin.path : [];
  if (start.length + q.path.length > 96)
    return { ok: false as const, code: "INVALID_PATH", message: "路径过长。" };
  const privateCards: string[] = q.combo?.match(/../g) ?? [];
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
    const next = q.path[at.path.length - start.length];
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
    !equal(id.rootBoard, origin.rootBoard) ||
    !equal(id.path, at.path) ||
    !equal(id.board, node.board) ||
    !equal(id.actions, node.actions) ||
    id.seat !== q.seat ||
    id.actor !== q.seat
  )
    return mismatch;
  return { ok: true as const, at, node, id, line };
}

export async function readDecisionLine(
  raw: string,
  origin: HarnessNodeIdentity,
  initial: unknown,
  execute: Read,
  {
    allowShow,
    allowGroupValues,
    requestedCombo,
  }: {
    allowShow: boolean;
    allowGroupValues: boolean;
    requestedCombo?: string;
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
        "检查 start、具名 path、行动 seat。node 不传手牌，combo/contributions 只传实体 combo，groups 只传分组。",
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
  let panel: "strategy" | "composition" | "ev";
  if (q.read === "node") {
    panel = "strategy";
  } else if (q.read === "groups") {
    const query = operations["range.analyze"].safeParse({
      ...requested,
      groups: q.groups,
      includeValues: allowGroupValues && !!q.includeValues,
      sampleLimit: q.sampleLimit,
    });
    if (!query.success)
      return {
        ok: false,
        code: "INVALID_INPUT",
        message: "检查分组条件和唯一 id。",
      };
    const result = await execute("range.analyze", query.data);
    if (!result.ok) return result;
    if (!matches(result.data)) return mismatch;
    if (q.includeValues && !allowGroupValues)
      evidence.values = "按本题授权和选牌范围，仅查分组策略，未请求分组 EV/EQ。";
    evidence.range = projectPublicEvidence(result.data, {
      maxBytes: 36000, sampleCards: true,
    }).data;
    panel = "composition";
  } else {
    const hand = { ...requested, combo: q.combo! };
    const parts = q.read === "contributions";
    const result = await execute("combo.inspect", {
      ...hand,
      includeValues: parts || !!q.includeValues,
    });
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
    evidence.hand = { ...row.data, identity: evidenceIdentity(result.data) };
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
  if (!q.show || !allowShow)
    return {
      ok: true,
      data: {
        ...evidence,
        display: { status: q.show ? "not-authorized" : "not-requested" },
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
