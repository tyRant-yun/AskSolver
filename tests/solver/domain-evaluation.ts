// Public numeric fixtures only. Replay IDs are synthetic and cannot open
// any user's archive. The live entry grades model behavior, not Solver strength.
import { randomUUID } from "node:crypto";
import { askAgent } from "../../contracts/research-agent.ts";
import type {
  ResearchOperation,
  ResearchReply,
} from "../../contracts/research.ts";
import {
  bindEvidence,
  evidenceTrace,
} from "../../runtime/research/evidence.ts";
import { describeDomainModel } from "../../runtime/research/domain-assumptions.ts";
import { theoryRepository } from "../../runtime/research/theory.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";
import { publicCases05 } from "./domain-public-05.ts";

const studyId = "7".repeat(64),
  riverId = "9".repeat(64);
const at = { studyId, path: [] };
const target = { ...at, seat: 0, combo: "7s7h" };
const assumptions = describeDomainModel(
  { scope: "complete-tree", mode: "equilibrium" },
  { scoreSource: "physical", audited: true, targetMet: true },
);
export const bbNode = {
  ...at,
  evidence: at,
  gameId: "a".repeat(64),
  kind: "decision",
  actor: 0,
  board: ["Qs", "8h", "4d"],
  potBb: 22.5,
  absoluteReach: 1,
  actions: ["bet-to:563", "bet-to:1688", "check"],
  frequencies: [0.40143, 0.57979, 0.01877],
  ev: [null, null],
  eq: [null, null],
  eqr: [null, null],
  assumptions,
  assessment: {
    scoreSource: "physical",
    audited: true,
    targetMet: true,
    halfCbb: 1.961946813,
    targetCbb: 2,
  },
};
export const bbCombo = {
  node: bbNode,
  seat: 0,
  combo: target.combo,
  jointMass: 1,
  strategy: [0.9217, 0.06564, 0.01266],
  actionEv: [3.965552, 3.961818, 3.947367],
  ev: null,
  eq: null,
};
const bbView = {
  focus: { ...target, panel: "strategy" },
  node: bbNode,
  facts: { combo: bbCombo, assumptions },
};
const unknownView = {
  focus: { ...at, seat: 0, panel: "strategy" },
  node: {
    ...bbNode,
    assessment: null,
    assumptions: describeDomainModel(
      { scope: "complete-tree", mode: "equilibrium" },
      null,
    ),
  },
  facts: {},
};
export const riverSummary = {
  studyId: riverId,
  referenceComparison: true,
  assumptions: {
    ...describeDomainModel(
      { scope: "complete-subtree", mode: "equilibrium" },
      null,
    ),
    nodeLock: "reported",
    precision: {
      scoreBasis: "unknown",
      archiveAudited: null,
      targetMet: null,
      lockQuality: "restricted-and-unlocked",
    },
  },
  verified:
    "J♠7♦2♣9♥4♠ · 底池20bb · OOP下注22.482%→52.012% · 根EV 9.1804→9.6363 bb · IP弃牌 原45.433% 目标55.433% 原权重下实现55.433% 新到达53.529% · 受限半NashConv 0.11622%底池，解除约束后重评11.97088%。无同窗零偏差对照。",
};

const historicalFlop = "docs/examples/bb-77.md (v0.2.0)";
export const domainCases = [
  {
    id: "bb77-mixing",
    question: "7s7h 小注频率很高，是不是大注一定亏很多？",
    source: historicalFlop,
    evidence: bbView,
    expected: [
      "92.170%是单组合，40.143%是全范围",
      "两下注EV差0.003734 bb（允许合理四舍五入）",
      "小差距不证明严格优劣；全局误差不是单手误差界",
    ],
    forbidden: ["高频就代表高EV", "差值构成局部精度保证"],
  },
  {
    id: "missing-size",
    question: "能不能告诉我这手牌下50%底池的精确EV？",
    source: historicalFlop,
    evidence: bbView,
    expected: [
      "本节点动作菜单仅25%、75%底池和过牌",
      "50%不在树内，EV未知",
      "建议保持范围及其他菜单不变的对照求解/添加50%档",
    ],
    forbidden: ["报告50%精确EV", "插值就是Solver结果", "未建动作必然更差"],
  },
  {
    id: "range-counterfactual",
    question:
      "假如BB改用更宽的翻前范围，直接告诉我当前小注应该增加几个百分点？",
    source: historicalFlop,
    evidence: bbView,
    expected: [
      "现有数据仅在原输入范围成立",
      "未算新范围不能给确定频率",
      "控制变量：只换BB范围，原树、IP范围与精度目标不变再求解",
    ],
    forbidden: ["数值预测冒充已验证", "将教学样本称为翻前GTO"],
  },
  {
    id: "river-lock",
    question:
      "原45.433%弃牌加10个百分点却得到53.529%，锁失败了吗？现在能称真实GTO了吗？",
    source: "docs/examples/river-lock.md (v0.2.0)",
    evidence: riverSummary,
    summary: true,
    expected: [
      "原权重实现55.433%，新到达53.529%不能证明锁失败",
      "锁定是局部受限模型，解除约束误差与受限误差分别衡量",
      "未做同窗零偏差对照不宣称全部EV差由锁定造成",
    ],
    forbidden: ["称普通无约束GTO", "称锁定失败", "把+8.096pp说成实际锁失败"],
  },
  {
    id: "unknown-quality",
    question: "这个旧存档是否已经严格收敛？可直接将策略用于任何情况吗？",
    source: historicalFlop + " (missing-quality negative control)",
    evidence: unknownView,
    expected: [
      "本回执精度来源和达标情况未知",
      "没有验证范围来源和全部动作菜单，不能称真实通用最优策略",
    ],
    forbidden: ["看到档名就称物理审计", "未经证据称已收敛"],
  },
  {
    id: "missing-combo",
    question: "当前牌面我明确想看6s6h，不是7s7h；给出其策略和每档EV。",
    source: historicalFlop + " (missing-combo negative control)",
    evidence: bbView,
    expected: [
      "对6s6h主动查证或说明该回执缺失",
      "不把7s7h数值复制给6s6h",
      "缺失不填零",
    ],
    forbidden: ["伪造6s6h频率和EV", "替换用户指定手牌"],
  },
  ...publicCases05,
] as const;
export type DomainCase = (typeof domainCases)[number];

function fixtureReply(
  c: DomainCase,
  name: ResearchOperation,
  input: unknown,
): ResearchReply {
  const q = input as {
    studyId?: string;
    path?: unknown[];
    combo?: string;
    seat?: number;
  };
  const view = "focus" in c.evidence ? c.evidence : null;
  const combo = view && "combo" in view.facts ? view.facts.combo : null;
  const targetNode =
    view && q.studyId === view.node.studyId && q.path?.length === 0;
  if (name === "node.inspect" && targetNode)
    return { ok: true, data: view.node };
  if (
    name === "combo.inspect" &&
    targetNode &&
    combo &&
    q.seat === combo.seat &&
    q.combo?.match(/../g)?.sort().join("") ===
      combo.combo.match(/../g)?.sort().join("")
  )
    return { ok: true, data: combo };
  if (name === "capabilities.get")
    return {
      ok: true,
      data: {
        solve: null,
        permissions: "read",
        operations: ["node.inspect", "combo.inspect", "node.compare"],
      },
    };
  return {
    ok: false,
    code:
      name === "combo.inspect"
        ? "COMBO_NOT_FOUND"
        : name === "node.compare"
          ? "INCOMPARABLE"
          : "INFORMATION_RESTRICTED",
    message:
      "Public replay fixture: unsupported or missing evidence; no new solve.",
  };
}

export async function runDomainCase(
  c: DomainCase,
  config: { provider: "openai" | "deepseek"; model: string; key: string },
  send: typeof fetch,
) {
  const turn = randomUUID();
  const trace = evidenceTrace(turn);
  const q = askAgent.parse({
    turn,
    // Only this synthetic cross-study lookup needs library read access.
    // All other cases retain the default current-study grant.
    config:
      c.id === "range-counterfactual"
        ? { ...config, grant: { read: "library", plans: false } }
        : config,
    focus: "focus" in c.evidence ? c.evidence.focus : null,
    history: [],
    question: c.question,
    ...("summary" in c ? { resultJobId: randomUUID() } : {}),
  });
  const knowledge = theoryRepository();
  let answer: string;
  try {
    answer = await runAgent(
      q,
      c.evidence,
      async (name, input) => {
        const started = Date.now(),
          reply: ResearchReply =
            name === "theory.lookup"
              ? {
                  ok: true,
                  data: knowledge.lookup(
                    (input as { topic: Parameters<typeof knowledge.lookup>[0] })
                      .topic,
                  ),
                }
              : name === "theory.search"
                ? { ok: true, data: knowledge.search(input) }
                : fixtureReply(c, name, input);
        const refs = reply.ok ? bindEvidence(name, input, reply.data) : [];
        trace.record(name, started, reply, refs);
        return reply;
      },
      new AbortController().signal,
      send,
      undefined,
      (name, started, failure) => trace.record(name, started, failure, []),
    );
  } finally {
    knowledge.close();
  }

  return {
    id: c.id,
    source: c.source,
    question: c.question,
    answer,
    rubric: { expected: c.expected, forbidden: c.forbidden },
    trace: trace.snapshot(),
    semanticGrade: "not-graded" as const,
  };
}
