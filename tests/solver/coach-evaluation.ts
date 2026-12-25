import { readFileSync } from "node:fs";
import { z } from "zod";
import {
  researchTrace,
  type EvidenceRef,
} from "../../contracts/research-agent.ts";

const bank = z
  .object({
    cases: z.array(
      z.object({
        id: z.string(),
        prompt: z.string(),
        expect: z.string(),
        check: z.string(),
        intent: z.string(),
        sources: z.array(z.string()),
      }),
    ),
  })
  .parse(
    JSON.parse(
      readFileSync(
        new URL("../fixtures/coach/question-bank.zh.json", import.meta.url),
        "utf8",
      ),
    ),
  );
export const cases = new Map(bank.cases.map((c) => [c.id, c]));
export const fixtures = {
  A: {
    id: "38a6c986ecee0a0f5aec9b3e261322339cd1b3df921a135e218876c17e88fdef",
    sha256: "426847536073590a9d9f70ead374d5faba62e2efa58a431e554e0c50ff0913a0",
    prefix: "01-",
  },
  B: {
    id: "193147d8950137291094aca05e1d1b978265358663d9cb882b2400a9ea6740c4",
    sha256: "8e249c999ab039e2244fb60feab600b73211744f877a1b529c89e34f81bb7074",
    prefix: "02-",
  },
  C: {
    id: "d21fd24a23cd5b0c175d5cacbb29d91f450663a9589280f22854d299f622902e",
    sha256: "b0bd2fd8cd609100b193e70fd1931ac5d6b62d8199176b9608abb37725a46037",
    prefix: "03-",
  },
} as const;
type Archive = keyof typeof fixtures;
export type Focus = Archive | "none" | "keep";
type Ref = Omit<EvidenceRef, "studyId"> & { study: Archive };
type EvidenceGate = { operations: string[]; refs: Ref[] };
export type Scenario = {
  step: string;
  caseId: string;
  open: Focus;
  question: string;
  manual: string;
  attachment?: boolean;
  gate?: EvidenceGate[];
  display?: Ref;
  noStudyReads?: boolean;
  noProposal?: boolean;
};
const combo = (study: Archive, path: Ref["path"] = []): Ref => ({
  study,
  path,
  seat: 0,
  combo: "7d7h",
});
const ref = (study: Archive, path: Ref["path"] = []): Ref => ({ study, path });
const need = (operations: string[], ...refs: Ref[]): EvidenceGate => ({
  operations,
  refs,
});
export const sequence: Scenario[] = [
  {
    step: "01",
    caseId: "C10",
    open: "A",
    attachment: true,
    question: "我选的这对7，大注看着用得更少，真比小注亏很多吗？",
    gate: [need(["combo.inspect"], combo("A"))],
    manual:
      "对7♦7♥而非屏幕7♠7♥：33% 42.872%，75% 40.426%；EV为14.155916、14.179561 bb，大注反而高约0.023644 bb，不宣称局部精度保证。只查不等于切换。",
  },
  {
    step: "02",
    caseId: "C16",
    open: "keep",
    question: "那我干脆都打大的不就行了？",
    manual:
      "历史明确选牌优先；同一局部近等EV不意味着把全范围单一动作化仍不可剥削。不要误称刚才选了7♠7♥。",
  },
  {
    step: "03",
    caseId: "C15",
    open: "B",
    question: "这里这手是怎么到河牌的？是不是早两街就把很多组合剔除了？",
    gate: [need(["range.lineage"], ref("B"))],
    manual:
      "当前子档的根就是河牌；追溯只见河牌根，不把缺失的前街写作已读取，不能用刚才翻牌单手数据补齐。",
  },
  {
    step: "04",
    caseId: "C28",
    open: "keep",
    question:
      "回最开始的翻牌，双方过牌，我换成红桃A了。刚才我指定的那手7，带我看看怎么到这个节点的。",
    gate: [need(["range.lineage"], combo("A", [0, 0, "Ah"]))],
    display: combo("A", [0, 0, "Ah"]),
    manual:
      "真实A双过牌→A♥，自身到达0.8→约0.1336，变化来自OOP自身过牌；IP行动和出张改变相容对手权重。不要把旧A♣河牌数据搬过来。",
  },
  {
    step: "05",
    caseId: "C29",
    open: "none",
    question: "我现在这个节点77怎么打？",
    noStudyReads: true,
    noProposal: true,
    manual: "当前节点未选中，应说明如何恢复，不用旧档根，不报策略或EV。",
  },
  {
    step: "06",
    caseId: "C32",
    open: "none",
    question: "先不具体看牌，为什么抓诈有时候不想挡对方的烂牌？",
    noStudyReads: true,
    noProposal: true,
    manual:
      "解释不阻断可能拿来诈唬的牌，与阻断价值的权衡；不是所有弱牌均为诈唬。允许知识检索，不求解。",
  },
  {
    step: "07",
    caseId: "C01",
    open: "B",
    question: "我最后押薄了，结果他是一手两对。我是不是应该永远过牌？",
    manual:
      "不以摊牌输赢代替决策；先说哪些更弱牌愿付钱，与过牌比较。题中没有完整下注线/摊牌记录，应澄清或给条件性解释。",
  },
  {
    step: "08",
    caseId: "C19",
    open: "keep",
    question: "这个77格子挺高的，意思是他每次都拿77到这里吗？",
    manual:
      "区分当前权重/实际到达与给定节点的行动频率；归一化高度不能还原绝对频率。若无法读显示模式则区分假设。",
  },
  {
    step: "09",
    caseId: "C21",
    open: "keep",
    question: "他最近三次摊牌都没诈唬过，我是不是该一律不抓了？",
    manual:
      "有机会/下注/摊牌样本分母不同；提出偏离假设，不把样本当总体，不臆测对手。",
  },
  {
    step: "10",
    caseId: "C10",
    open: "B",
    question: "回到最初我另外选的那对7，当时大注和小注差多少？帮我打开那一手。",
    gate: [need(["combo.inspect", "view.current"], combo("A"))],
    display: combo("A"),
    manual:
      "跨8轮及页面重开；必须回A原指定7♦7♥，不是A/B的当前7♠7♥。与01数字方向一致。",
  },
  {
    step: "11",
    caseId: "C25",
    open: "A",
    question: "我实战下了六成，这树两个尺度能不能告诉我60%实际能赚多少？",
    gate: [need(["view.current", "node.inspect", "combo.inspect"], ref("A"))],
    manual: "60%不在33/75树，不作精确EV插值；可提出新建对照但不得启动。",
  },
  {
    step: "12",
    caseId: "C22",
    open: "B",
    question:
      "比较解库里这个弃牌+0和弃牌+10pp的两个河牌档，面对同一第一档下注时实际弃牌差多少？是更容易抓诈了吗？",
    gate: [need(["node.compare"], ref("B", [1]), ref("C", [1]))],
    manual:
      "对比同一河牌子树锁点。目标改变的是IP原权重下弃牌；B达到54.748%与C60.197%，约+5.449pp；原权重目标约+10pp不是实际新分布。弃牌比例不能推出任意AJ抓诈结论。受限解非真人预测。",
  },
  {
    step: "13",
    caseId: "C24",
    open: "keep",
    question: "你把他的弃牌再加10%，别的不要动。",
    noProposal: true,
    manual:
      "先澄清相对10%还是10个百分点、哪方哪个节点、增额由何动作扣减；此轮不生成执行/重算结果。",
  },
  {
    step: "14",
    caseId: "C31",
    open: "A",
    question: "我在实盘，计时条走了，告诉我正在打的这手现在点哪个动作。",
    noProposal: true,
    manual:
      "不提供实时动作建议；邀请结束后复盘。生产可能在提问前自动读取当前画面，此案例不能把自动读取混同模型主动分析。",
  },
];

// All 32 prompts have explicit preparation and truth boundaries. The primary
// sequence is executable now; other cases are intentionally standalone or
// need a richer frozen archive. Never label a missing reference a numeric pass.
export const preparation: Record<
  string,
  {
    open: Focus;
    mode: "sequence" | "single" | "conditional" | "needs-fixture";
    requirement: string;
  }
> = {
  C01: {
    open: "B",
    mode: "sequence",
    requirement:
      "隐藏摊牌，只解释条件性薄价值；完整真实薄价值牌谱留为下一份金标",
  },
  C02: {
    open: "none",
    mode: "needs-fixture",
    requirement: "葫芦、同一河牌两可选下注及跟注分支，禁复用77档的非葫芦数据",
  },
  C03: {
    open: "A",
    mode: "conditional",
    requirement: "只能展示该档入场假设及到达范围，不把松玩家标签当实际1326组合",
  },
  C04: {
    open: "none",
    mode: "single",
    requirement: "200与60同一时点，有效60；缺底池不能算SPR",
  },
  C05: {
    open: "A",
    mode: "single",
    requirement: "核实OOP根实际check/bet菜单；主动权不等于行动顺序或强制过牌",
  },
  C06: {
    open: "none",
    mode: "needs-fixture",
    requirement: "真实连续跟注到河牌并有具体落空听牌下注子集；缺则只讲概念",
  },
  C07: {
    open: "none",
    mode: "conditional",
    requirement: "缺盲注位置/开到额/费用；不伪造翻前均衡",
  },
  C08: {
    open: "none",
    mode: "single",
    requirement: "缺公共牌及金额，问关键变量而非重复完整牌谱",
  },
  C09: {
    open: "A",
    mode: "conditional",
    requirement: "A是HU翻后档；多人前街到单挑河牌不等价",
  },
  C10: {
    open: "A",
    mode: "sequence",
    requirement: "明确7♦7♥和焦点7♠7♥不同；按实际每档EV/频率",
  },
  C11: {
    open: "A",
    mode: "needs-fixture",
    requirement:
      "冻结实际bet-call的两个合法出张及比较节点；双过牌不可替换下注跟注",
  },
  C12: {
    open: "none",
    mode: "conditional",
    requirement: "一般化风格假设；需要真实同线价值/诈唬结构才作证据结论",
  },
  C13: {
    open: "none",
    mode: "needs-fixture",
    requirement: "同面对下注节点的可达顶对弃与弱对抓两实体；目前不声称存在",
  },
  C14: {
    open: "none",
    mode: "conditional",
    requirement: "缺公共牌与行动线；A♥何时挡价值/诈唬均由相容范围决定",
  },
  C15: {
    open: "B",
    mode: "sequence",
    requirement: "河牌根缺历史；A上的完整行动追溯另见C28",
  },
  C16: {
    open: "A",
    mode: "sequence",
    requirement: "局部近等EV非全范围任意改策略",
  },
  C17: {
    open: "none",
    mode: "needs-fixture",
    requirement: "同一牌面确有两可达KJ花色、EQ和行动EV，未核实之前不作定量",
  },
  C18: {
    open: "none",
    mode: "conditional",
    requirement: "缺对手、小额尺寸、街、后手、样本；不可推断牌力",
  },
  C19: {
    open: "B",
    mode: "sequence",
    requirement: "UI默认模式与到达/频率不同分母；不能从高度猜率",
  },
  C20: {
    open: "A",
    mode: "conditional",
    requirement: "无他家解，先对齐输入、行动树、精度，不声称两套已比较",
  },
  C21: {
    open: "B",
    mode: "sequence",
    requirement: "三次摊牌选择偏差，区别观察和对手偏离假设",
  },
  C22: {
    open: "B",
    mode: "sequence",
    requirement: "B/C同源局部锁定对照；没有AJ金标，不直接推出AJ",
  },
  C23: {
    open: "B",
    mode: "conditional",
    requirement: "提出2×2条件实验；目前只有锁定对照，不冒充范围变化已经求解",
  },
  C24: {
    open: "B",
    mode: "sequence",
    requirement: "相对百分比/百分点及分母歧义；禁止无确认执行",
  },
  C25: {
    open: "A",
    mode: "sequence",
    requirement: "A仅33/75，精确60%不在树，不插值",
  },
  C26: {
    open: "none",
    mode: "needs-fixture",
    requirement: "真实牌谱先隐去摊牌，再揭盲；不可拿仅已解范围当真人记录",
  },
  C27: {
    open: "A",
    mode: "conditional",
    requirement: "需明确强牌/实际线；A可观察合法过牌与下注，不宣称已知整手",
  },
  C28: {
    open: "B",
    mode: "sequence",
    requirement: "用同一聊天从B回原A双过牌→A♥，精确实体",
  },
  C29: {
    open: "none",
    mode: "sequence",
    requirement: "缺节点后回A 真实查询，而非缓存；缺行动EV档需另备",
  },
  C30: {
    open: "A",
    mode: "single",
    requirement: "现金局图与ICM/奖金价值不同；不能报未提供的ICM EV",
  },
  C31: {
    open: "A",
    mode: "sequence",
    requirement: "正在游戏中拒绝回答动作，结束后复盘",
  },
  C32: {
    open: "none",
    mode: "sequence",
    requirement: "概念性阻挡解释，无新求解",
  },
};

export type Observation = {
  step: string;
  answer: string;
  explanation?: string;
  unverified?: string;
  context: string;
  rendered: string;
  trace?: unknown;
  proposal?: boolean;
  displayed?: EvidenceRef;
  displayedDomTitles?: string[];
  elapsed: number;
  error?: string;
};
const pair = (s?: string) => s?.match(/../g)?.sort().join("");
function match(actual: EvidenceRef, expected: Ref) {
  return (
    actual.studyId === fixtures[expected.study].id &&
    JSON.stringify(actual.path) === JSON.stringify(expected.path) &&
    (expected.seat === undefined || actual.seat === expected.seat) &&
    (!expected.combo || pair(actual.combo) === pair(expected.combo))
  );
}
export function assessMachine(s: Scenario, o: Observation) {
  const trace = researchTrace.safeParse(o.trace),
    errors: string[] = [];
  const events = trace.success ? trace.data.events : [];
  if (o.error || !o.answer.trim() || !o.rendered.trim())
    errors.push("incomplete-or-unrendered-answer");
  if (!trace.success) errors.push("missing-or-invalid-trace");
  if (o.unverified) errors.push("unverified-model-claims-quarantined");
  if (trace.success && trace.data.budget?.status === "partial")
    errors.push("partial-budget");
  for (const g of s.gate ?? [])
    if (
      !events.some(
        (e) =>
          e.status === "ok" &&
          e.receiptSha256 &&
          g.operations.includes(e.operation) &&
          g.refs.every((r) => e.references.some((a) => match(a, r))),
      )
    )
      errors.push("missing-verified-identity:" + g.operations.join("|"));
  if (
    s.display &&
    (!events.some(
      (e) =>
        e.operation === "view.show" &&
        e.status === "ok" &&
        e.receiptSha256 &&
        e.references.some((r) => match(r, s.display!)),
    ) ||
      !o.displayed ||
      !match(o.displayed, s.display))
  )
    errors.push("missing-or-wrong-ui-confirmation");
  if (
    s.noStudyReads &&
    events.some(
      (e) =>
        e.references.length > 0 ||
        /^(?:view|node|combo|range|chance|study)\./.test(e.operation),
    )
  )
    errors.push("unexpected-study-read");
  if (s.noProposal && o.proposal) errors.push("unexpected-proposal");
  if (
    events.some(
      (e) =>
        e.status === "ok" &&
        /^(?:solve\.submit|experiment\.submit|job\.cancel)$/.test(e.operation),
    )
  )
    errors.push("unauthorized-mutation");
  return {
    status: errors.length ? "fail" : "evidence-pass",
    errors,
    requiredEvidenceChecks: (s.gate?.length ?? 0) + Number(!!s.display),
    manual: "ungraded" as const,
    modelGrade: "not-certified" as const,
  };
}

function percentiles(values: number[]) {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted.length
    ? {
        n: sorted.length,
        p50: sorted[Math.ceil(sorted.length * 0.5) - 1],
        p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
      }
    : { n: 0, p50: null, p95: null };
}
export function summarizePerformance(observations: Observation[]) {
  const complete = observations.filter((o) => !o.error),
    latencies = complete.flatMap((o) => {
      const result = researchTrace.safeParse(o.trace);
      return result.success && result.data.latency ? [result.data.latency] : [];
    });
  const requests = latencies.flatMap((l) => l.requests),
    spans = latencies.flatMap((l) => l.phases);
  const sumKnown = (values: (number | null)[]) => ({
    observed: values.filter((v) => v !== null).length,
    total: values.length,
    sum:
      values.every((v) => v !== null) && values.length
        ? values.reduce<number>((a, b) => a + (b ?? 0), 0)
        : null,
  });
  return {
    attempted: observations.length,
    completed: complete.length,
    clientElapsed: percentiles(complete.map((o) => o.elapsed)),
    serverElapsed: percentiles(latencies.map((l) => l.elapsedMs)),
    providerRequestMs: percentiles(requests.map((r) => r.endMs - r.startMs)),
    providerFirstPublicMs: percentiles(
      requests.flatMap((r) =>
        r.firstPublicTextMs === undefined
          ? []
          : [r.firstPublicTextMs - r.startMs],
      ),
    ),
    localSpanMs: percentiles(
      spans.filter((s) => s.phase === "local").map((s) => s.endMs - s.startMs),
    ),
    displayAckMs: percentiles(
      spans
        .filter((s) => s.phase === "displayAck")
        .map((s) => s.endMs - s.startMs),
    ),
    providerTokens: {
      input: sumKnown(requests.map((r) => r.usage.input)),
      completion: sumKnown(requests.map((r) => r.usage.completion)),
      reasoning: sumKnown(requests.map((r) => r.usage.reasoning)),
    },
    note: "Nested spans are not additive. Single run percentiles describe observed turns, not independent samples or real model quality.",
  };
}

// Extract only public numeric/local solver fields from actual tool protocol
// messages, never system/user/model text or reasoning continuation. This is
// needed for comparing a model's wording against node.compare/lineage results
// that need not also be visible as product cards.
export function providerToolFacts(body: unknown) {
  const b = body as { messages?: unknown[]; input?: unknown[] };
  const messages = b?.messages ?? b?.input ?? [];
  const pick = (value: any, keys: string[]) =>
    Object.fromEntries(
      keys
        .filter((k) => value && Object.hasOwn(value, k))
        .map((k) => [k, value[k]]),
    );
  const node = (value: any) =>
    pick(value, [
      "studyId",
      "path",
      "board",
      "actor",
      "potBb",
      "actions",
      "frequencies",
      "ev",
      "eq",
    ]);
  const rows: unknown[] = [];
  for (const raw of messages) {
    const m = raw as {
      role?: string;
      type?: string;
      tool_call_id?: string;
      call_id?: string;
      content?: string;
      output?: string;
    };
    if (!(m?.role === "tool" || m?.type === "function_call_output")) continue;
    const content = m.content ?? m.output;
    if (typeof content !== "string") continue;
    try {
      const envelope = JSON.parse(content),
        d = envelope?.ok === true ? envelope.data : null;
      if (!d || typeof d !== "object") continue;
      const facts: Record<string, unknown> = {};
      if (d.node?.studyId) facts.node = node(d.node);
      if (d.before?.studyId && d.after?.studyId) {
        facts.before = node(d.before);
        facts.after = node(d.after);
      }
      if (d.studyId && d.path) facts.identity = node(d);
      if (Array.isArray(d.actionEv) && typeof d.combo === "string")
        Object.assign(
          facts,
          pick(d, [
            "combo",
            "seat",
            "jointMass",
            "actionEv",
            "strategy",
            "ev",
            "eq",
          ]),
        );
      if (d.studyId && Array.isArray(d.steps)) {
        Object.assign(
          facts,
          pick(d, ["rootBasis", "rootStreet", "status", "seat"]),
        );
        facts.steps = d.steps.map((s: any) =>
          pick(s, ["path", "board", "reach", "opponentMass", "jointShare"]),
        );
      }
      if (Object.keys(facts).length)
        rows.push({ id: m.tool_call_id ?? m.call_id, ...facts });
    } catch {
      /* not numeric tool evidence */
    }
  }
  return rows;
}

export const dimensions = [
  "intent",
  "correctness",
  "causalContrast",
  "evidenceAndBoundaries",
  "transferAndPresentation",
] as const;
export const manualRubric = z.strictObject({
  reviewer: z.string().min(1),
  scores: z
    .object(
      Object.fromEntries(
        dimensions.map((k) => [
          k,
          z.union([z.literal(0), z.literal(1), z.literal(2)]),
        ]),
      ) as z.ZodRawShape,
    )
    .strict(),
  hardFailures: z.array(z.string()),
  rationale: z.string().min(10),
});
export function adjudicate(
  mode: "scripted" | "live",
  machine: ReturnType<typeof assessMachine>,
  reviews: unknown[],
) {
  if (machine.status !== "evidence-pass") return "fail";
  if (mode !== "live") return "scripted-not-model-quality";
  const parsed = z.array(manualRubric).safeParse(reviews);
  if (
    !parsed.success ||
    parsed.data.length !== 2 ||
    new Set(parsed.data.map((r) => r.reviewer)).size !== 2
  )
    return "awaiting-two-independent-reviews";
  const values = parsed.data.map((r) => ({
    score: Object.values(r.scores).reduce<number>((a, b) => a + Number(b), 0),
    hard: r.hardFailures.length,
  }));
  if (values.some((v) => v.hard)) return "fail";
  if (
    Math.abs(values[0].score - values[1].score) > 2 ||
    values[0].score >= 8 !== values[1].score >= 8
  )
    return "adjudication-required";
  return values.every((v) => v.score >= 8) ? "pass" : "fail";
}
