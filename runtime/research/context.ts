import { studyQuality } from "../../contracts/study-quality.ts";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { researchFocus, type ResearchFocus } from "../../contracts/research.ts";
import { problem, type observations } from "./observe.ts";
import { classCardFacts, comboCardFacts } from "./card-facts.ts";
import { comboMetricsEvidence } from "./metric-facts.ts";

const lease = z.string().uuid();
const message = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("start") }),
  z.strictObject({ action: z.literal("stop"), lease }),
  z.strictObject({
    action: z.literal("update"),
    lease,
    focus: researchFocus.nullable(),
    sequence: z.number().int().nonnegative().optional(),
  }),
]);
function unavailable() {
  return problem(
    "VIEW_UNAVAILABLE",
    "当前画面未共享或正在切换。请在解库的 AI 悬浮球共享当前视图，等待加载完成。",
  );
}
export function sharedView(now = Date.now) {
  let owner = "",
    until = 0;
  let snapshot: { focus: ResearchFocus; revision: string } | undefined;
  let sequence: number | undefined;
  const waiting = new Set<() => void>();
  const live = () => !!owner && now() < until;
  function wake() {
    for (const done of waiting) done();
  }
  function reset() {
    owner = "";
    until = 0;
    snapshot = undefined;
    sequence = undefined;
    wake();
  }
  function desktop(raw: unknown, enabled: boolean) {
    const q = message.safeParse(raw);
    if (!live() || !enabled) reset();
    if (!enabled)
      return {
        ok: false,
        message: "请先在「打开研究 → AI 接入」开启只读或计算授权。",
      };
    if (!q.success) return { ok: false, message: "当前视图格式无效。" };
    const m = q.data;
    if (m.action === "start") {
      if (owner)
        return {
          ok: false,
          message: "已有窗口正在共享，请先在该窗口停止共享。",
        };
      owner = randomUUID();
      until = now() + 4000;
      return { ok: true, lease: owner };
    }
    if (m.lease !== owner)
      return { ok: false, message: "共享已失效，请重新开启。" };
    if (m.action === "stop") {
      reset();
      return { ok: true };
    }
    if (sequence !== undefined && (m.sequence === undefined || m.sequence < sequence))
      return {ok:false, message:"共享更新已过期。"};
    const changed = m.sequence !== sequence;
    sequence = m.sequence;
    until = now() + 4000;
    if (!m.focus) snapshot = undefined;
    else if (changed || JSON.stringify(snapshot?.focus) !== JSON.stringify(m.focus))
      snapshot = { focus: m.focus, revision: randomUUID() };
    wake();
    return { ok: true };
  }
  // Require a fresh UI heartbeat for each question. A late response cannot
  // outlive a change of archive, selection, viewer or desktop authorization.
  async function current<T>(read: (f: ResearchFocus) => Promise<T>) {
    if (!live() || waiting.size >= 16) throw unavailable();
    const id = owner;
    async function pulse() {
      await new Promise<void>((resolve, reject) => {
        function done() {
          clearTimeout(timer);
          waiting.delete(done);
          resolve();
        }
        const timer = setTimeout(() => {
          waiting.delete(done);
          reject(unavailable());
        }, 1900);
        waiting.add(done);
      });
      if (!live() || owner !== id || !snapshot) throw unavailable();
      return snapshot;
    }
    const captured = await pulse();
    const result = await read(captured.focus);
    if (captured !== snapshot || captured !== (await pulse()))
      throw unavailable();
    return { ...captured, ...result };
  }
  return { reset, desktop, current, live };
}

function format(action: string) {
  if (action === "fold") return "弃牌";
  if (action === "check") return "过牌";
  if (action === "call") return "跟注";
  return (
    (action.startsWith("bet") ? "下注到 " : "加注到 ") +
    Number(action.split(":")[1]) / 100 +
    " bb"
  );
}
type Reader = ReturnType<typeof observations>;
export function viewEvidence(reader: Reader) {
  return async (f: ResearchFocus, verifyEv?: {signal:AbortSignal}, workflowMetadata=false) => {
    const { studyId, path, seat, combo, hand } = f;
    const { observation: node, report } = await reader.inspect(
      studyId,
      path,
      combo || hand ? seat : undefined,
      true, (f.panel === "ev" || f.panel === "ranges" || f.panel === "strategy" && !!combo) && !!verifyEv, verifyEv?.signal, seat,
    );
    const rootPotBb = node.metricFacts.quality.rootPotBb;
    const line: string[] = node.ledgerFacts?.history.map(step=>
      step.kind==="deal" ? ("发牌 " + step.card) :
        (step.actor===0?"OOP ":"IP ")+format(step.action),
    )??[];
    // Legacy/mock readers can omit the optional ledger. Actual archived
    // readers use the single authenticated walk, including the line.
    if(!node.ledgerFacts) for (const [i, step] of path.entries()) {
      if (typeof step === "string") {
        line.push("发牌 " + step);
        continue;
      }
      const { observation: p } = await reader.inspect(
        studyId,
        path.slice(0, i),
      );
      if (p.actor === null || !p.actions[step])
        throw problem("INVALID_PATH", "无效行动");
      line.push((p.actor === 0 ? "OOP " : "IP ") + format(p.actions[step]));
    }
    const row = combo
      ? report?.rows.find(
          (r) =>
            r.combo === combo || r.combo === combo.slice(2) + combo.slice(0, 2),
        )
      : undefined;
    if (combo && !row)
      throw problem("COMBO_NOT_FOUND", "当前范围没有这个组合，请重新选择。");
    const assessment = node.assessment;
    const quality = node.quality
      ? "Node Lock · " +
        node.mode +
        " · 受限误差 " +
        node.quality.restricted.halfNashConvPctPot.toFixed(3) +
        "% 底池"
      : !assessment
        ? "精度未知"
        : studyQuality(assessment, (rootPotBb ?? 0) * 100) || "精度未知";
    // This range was already used for the selected combo. Check its
    // denominator locally instead of sending the range or valuing it again.
    const total = workflowMetadata && report && row && row.jointMass>0 && report.seat===seat &&
      report.jointMass >= row.jointMass && Number.isFinite(report.jointMass) &&
      Math.abs(report.rows.reduce((sum,x)=>sum+x.jointMass,0)-report.jointMass)<=1e-7*report.jointMass
      ? report.jointMass : undefined;
    const facts = {
      ...(total && row ? { observedRangeMass:total, selectedShare:row.jointMass/total } : {}),
      board: node.board,
      line,
      kind: node.kind,
      actor: node.actor,
      potBb: node.potBb,
      actions: node.actions,
      frequencies: node.frequencies,
      absoluteReach: node.absoluteReach,
      contributionsAvailable:node.reportCapabilities?.contributions===true&&seat===node.actor&&node.absoluteReach>0&&node.board.length>=4,
      quality,
      assumptions: node.assumptions,
      combo: row,
      ...(node.valueStatus?{valueStatus:node.valueStatus,evaluation:node.evaluation}:{}),
      metricFacts: node.metricFacts,
      ledgerFacts: node.ledgerFacts,
      comboMetricFacts: row ? comboMetricsEvidence(node, seat, row, node.lockReference.encoding) : undefined,
      cardFacts: row ? comboCardFacts(node, seat, row, node.valueStatus) : undefined,
      handCardFacts: hand && !combo && report ? classCardFacts(node, seat, hand, report.rows, node.valueStatus) : undefined,
      hand: hand && !combo ? (report?.classes[hand] ?? null) : undefined,
    };
    return { facts, node };
  };
}
