import { z } from "zod";
import {
  domainAssumptions,
  type DomainAssumptions,
} from "../../contracts/research-assumptions.ts";
import type { StudyMeta } from "../../contracts/solver/offline-study.ts";

const assessmentInfo = z.object({
  scoreSource: z.enum(["physical", "training"]).nullish(),
  audited: z.boolean().optional(),
  targetMet: z.boolean().nullish(),
});

// A model boundary, not a generic poker disclaimer. Reuse in the full agent,
// read-only tutor and tool-disabled result explanation. Only material caveats
// belong in the answer; unverifiable facts stay unknown.
export const domainModelInstructions = `【答复与研究模型边界】
首句直接给出可核对的关键判断，或明确缺少证据；不要用“证据已足够，我将核对”等空前言。教学条目及历史案例索引不是本局Solver实测。
需要确认待跟金额、相对下注/加注比例、有效后手或 SPR 时，使用当前视图的 ledgerFacts 或 node.inspect(includeLedger:true)；无账本或缺字段保持未知，不从底池或下注到额猜。
动作单位、局部支持集/EV差、评价根误差和锁定权重差优先采用 metricFacts 与 comboMetricFacts；截断时使用 retained 事实或标明缺证，不自行补账本或推因果。
牌型和听牌优先使用程序判定的 cardFacts（view.current 或 combo.inspect）；缺失时核实实体组合，不猜。牌类可用 range.report 的 hand 参数，仅据返回的存档组合，不臆测花色。名义顺子/同花完成牌只按已知牌计算，不代表保证获胜的出张、权益或已知对手底牌。
Solver 实测只对给定双人翻后模型成立，不等于真实德州扑克的无条件最优策略。动作抽象限制双方可选下注/加注；未建的动作不能比较 EV，也不能说不该选。整棵已建树不等于全部合法下注。
范围、位置、底池、有效筹码、抽水与锁定是模型前提，不是求解结果。先用当前证据核对影响本题的假设；范围来源、全菜单、抽水或精度缺失就说未知，不按经验补造。启发式翻前范围不能称为已求出的均衡范围。
区分工具实测、计算推导、策略解释/假说；无因果证据不把频率变化归因于某一机制。只要同一组合两个以上动作有正频率，92%与6%仍为混合而非纯策略。混合策略的极小动作 EV 差不证明严格优劣；全树或受限半 NashConv 不能当单手EV误差界、置信区间或跨实验EV差的显著性阈值。仅训练估计、目标未达或误差未知不称已收敛。
Node Lock 的局部受限均衡或固定策略最佳响应不是新的无约束 GTO；区分锁定前后到达权重、受限误差和解除约束后的误差。
用户问更换范围、尺寸、锁定或未建动作后的结果时，优先查证、必要时只建议一次控制变量的对照求解；没算过的 EV、频率和胜率不报具体数字。无工具时说明无法核实。只提示真正影响当前问题的限制，无需每次罗列全部前提。`;

// Deliberately do not infer rake, original preflop predictor, complete tree
// menus or an unlocked solution from archive identity alone.
export function describeDomainModel(
  meta: Pick<StudyMeta, "scope" | "mode" | "nodeLock" | "quality">,
  rawAssessment: unknown,
): DomainAssumptions {
  const assessment = assessmentInfo.safeParse(rawAssessment).data;
  const lock = meta.nodeLock ?? meta.quality?.solution;
  return domainAssumptions.parse({
    game: "two-player-postflop",
    studyScope: meta.scope ?? null,
    analysisMode: meta.mode ?? null,
    actionSpace: "recorded-actions-only",
    completeActionMenu: "not-in-current-receipt",
    ranges: "conditional-on-input-ranges",
    preflopRangeProvenance: "not-verified",
    rake: "not-verified",
    nodeLock: lock ? "reported" : "not-reported",
    precision: {
      scoreBasis: assessment?.scoreSource ?? "unknown",
      archiveAudited: assessment?.audited ?? null,
      targetMet: assessment?.targetMet ?? null,
      lockQuality: lock ? "restricted-and-unlocked" : "not-reported",
    },
  });
}
