import { experimentVersion, type ExperimentPlan } from "../../contracts/research-opponent.ts";
import { opponentHeader, opponentReport, type OpponentReport } from "../../contracts/research-opponent-report.ts";
import { verifyOpponent } from "./opponent-evidence.ts";
import { checkLockBody, lockProcess } from "./lock-process.ts";
import { inspectionSource, type InspectionPages, type InspectedPage } from "./inspection-pages.ts";
import { lockWorkerFailure, type LockGrant } from "./lock-budget.ts";
import { unpackComparison } from "./paired-wire.ts";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import pin from "../../contracts/solver/paired-lock-engine.json";
import compact from "../../contracts/solver/compact-worker.json";
import type { LockPlan } from "../../contracts/research.ts";
import { pairedVersion } from "../../contracts/research-paired.ts";
import { maxPairedWork, pairedHeader, pairedReport, traversalVersion, type PairedHeader, type PairedReport } from "../../contracts/research-paired-report.ts";
import { archivePublicationIdentity, M } from "../analysis/managed-studies.ts";
import { policyArchiveLayout } from "../engines/policy-archive-reader.ts";
import { plainDirectory } from "../go-solver-assets.ts";
import { hash } from "../store.ts";
import { problem, type Cpu } from "./observe.ts";
import { verifyPaired } from "./paired-evidence.ts";

// Only a reviewed, same-source distribution may advertise adaptive admission.
// A previous CLI rejects grants exceeding 2 GiB even on a larger host.
export const adaptiveLock = "budgetProtocol" in pin && pin.budgetProtocol==="physical-lock-budget/1" &&
  pin.sourceCommit===pin.baseCommit && pin.baseCommit===compact.sourceCommit;
const modelReady = adaptiveLock && "opponentProtocol" in pin && pin.opponentProtocol===experimentVersion &&
  ["opponent.py","model_rules.py","hand_roles.py","sensitivity.py","risk.py"].every(name=>Object.hasOwn(pin.modules,name));
// Only the reviewed, authenticated module set may advertise the new cost model.
const traversalReady = adaptiveLock && Object.hasOwn(pin.modules, "window_budget.py");
const features = {
  ...(modelReady ? {opponentProtocol:experimentVersion, maxScenarios:25, maxRules:64, maxPageRows:24} : {}),
  version: pairedVersion, engineCommit: pin.sourceCommit, streets: ["flop", "turn", "river"],
  backend: "cpu-fp64", maxLocks: 8, maxObservations: 8, maxPath: 24, maxRounds: 4096,
  ...(traversalReady
    ? { windowWork: traversalVersion, maxNodes: Math.floor(maxPairedWork / 1026) }
    : { maxNodes: 20_000 }),
  maxPairCells: 20_000_000, maxWork: maxPairedWork, ...(adaptiveLock?{memory:"runtime-grant"}:{maxBytes:1024*M}),
  source: "managed original policy-lossless-1, exact raw-average-fp32, HU, no rake",
  modes: { response: "one exact response per frozen opponent", equilibrium: "paired constrained re-solve" },
  result: "job.get.result, no derived study",
} as const;
export const pairedCommit = pin.sourceCommit;

// Additive, explicit research capability. No development path, environment
// switch or neighbouring unverified package may enable it.
function engine(cpu: Cpu) {
  const host = cpu.host.policyHost;
  if (!host?.policyWindow || cpu.policyLockSource !== pin.compactManifestSha256 ||
      compact.sourceCommit !== pin.baseCommit || pin.version !== pairedVersion) return;
  const dir = resolve(host.evaluationRoot, "../..", "paired-core");
  const modules = join(dir, "node_lock");
  try {
    plainDirectory(dir);
    plainDirectory(modules);
    if (readdirSync(dir).length !== 1 || readdirSync(modules).length !== Object.keys(pin.modules).length) return;
    for (const [name, sha] of Object.entries(pin.modules)) {
      const file = join(modules, name);
      const st = lstatSync(file);
      if (!st.isFile() || st.size > 128 * 1024 || hash(readFileSync(file)) !== sha) return;
    }
    return { host, dir };
  } catch {
    // Missing or untrusted optional modules never disable the verified v1 worker.
    return;
  }
}

export function pairedFeatures(cpu: Cpu) {
  return engine(cpu) ? features : undefined;
}

const script = "import sys;sys.path[:0]=sys.argv[1:3];del sys.argv[1:3];from node_lock.__main__ import main;raise SystemExit(main())";
// Old verified workers still provide one complete ordinary page.
const pagesScript="import sys;sys.path[:0]=sys.argv[1:3];del sys.argv[1:3];from node_lock import __main__ as m;raise SystemExit(m.main(read_ahead=True) if getattr(m,'PAGE_PROTOCOL',None)=='nearby-inspection/1' else m.main())";
type Run<P = LockPlan> = { cpu: Cpu; plan: P; signal: AbortSignal; grant: LockGrant; pages?: InspectionPages };

const reasons:Record<string,string> = {
  MODEL_VERSION:"对手模型版本不匹配，请重新载入实验计划",
  MODEL_SOURCE:"原档摘要、来源或精度不匹配，请重新打开登记的完整原档",
  MODEL_NO_MATCH:"有规则找不到可达组合，请核对街道、行动金额、牌型和组合筛选",
  MODEL_ANCESTOR:"上游锁定使指定组合无法到达，请检查上游频率或移除后续约束",
  MODEL_UNREACHABLE:"指定位置或组合在参考策略下不可达，请检查对手行动、撞牌和上游到达",
  MODEL_PATH:"选择的行动与对手席位或观察根不符，请核对物理路径",
  MODEL_OBSERVE:"观察点需要轮到回应方行动，请重新选择观察点或重置分页",
  MODEL_CONFLICT:"规则重复命中同一手牌，请分开筛选或明确选择按顺序叠加",
  MODEL_CAPACITY:"频率总量无法满足，请减小幅度或扩大补足频率的动作范围",
  MODEL_REDISTRIBUTE:"没有可供分配的另一动作，请改选过牌、跟注或按比例分配",
  MODEL_HAND:"原档范围内找不到指定实体组合，请从当前手牌列表选择",
  MODEL_ACTION:"原档的动作或金额顺序已变化，请重新选择并检查覆写",
  MODEL_OVERRIDE:"人工覆写需要完整的动作概率且总和为 100%",
  MODEL_PAGE:"检查页已失效，请重置分页并重新预览",
};
async function invoke({cpu,plan,signal,grant,pages}: Run<LockPlan | ExperimentPlan>, action:"preview"|"solve") {
  signal.throwIfAborted();
  const selected = engine(cpu);
  if (!selected || (plan.rule.kind==="opponent" && !modelReady))
    throw problem("LOCK_UNAVAILABLE","当前未启用经过核验的三街实验模块");
  const {host,dir}=selected;
  const {studyId}=plan;
  const entry = cpu.find(studyId);
  const source = cpu.catalog.list().entries.find(e => e.receipt.manifestSha256 === studyId && e.available && !e.trash);
  if (!entry || !source) throw problem("REFERENCE_REQUIRED", "需要已登记且可读的参考档");
  if (entry.analysisProfile !== "fixed-policy-lazy/1" || policyArchiveLayout(entry.archive, studyId) !== "policy-lossless-1")
    throw problem("LOCK_UNAVAILABLE", "只支持完整原始策略档，派生窗口和旧值档不可用");
  const { nodes } = source.receipt;
  if (typeof nodes !== "number" || !Number.isSafeInteger(nodes) || nodes <= 0)
    throw problem("RESOURCE_LIMIT", "缺少可验证的原档节点预算");
  const body = JSON.stringify({ action, plan });
  const archive=entry.archive;
  const stamp = archivePublicationIdentity(archive);
  function fresh() {
    signal.throwIfAborted();
    if (!cpu.find(studyId) || hash(archivePublicationIdentity(archive)) !== hash(stamp) || !engine(cpu))
      throw problem("STALE_PREVIEW", "参考档或研究模块发生变化，请重新预览");
  }
  const model = pages && action==="preview" && plan.rule.kind==="opponent" ? plan as ExperimentPlan : undefined;
  if(model)checkLockBody(body);
  const verified = model ? await inspectionSource(entry.archive,nodes,pairedCommit,signal) : undefined;
  if(verified&&model&&pages){
    const hit=pages.get(verified,model,grant.memoryBytes);
    if(hit){fresh();return {result:hit,pageReused:true as const};}
  }
  const { raw, code } = await lockProcess(host.python, [
    verified?pagesScript:script, host.evaluationRoot, dir, entry.archive, studyId,
    "--source-nodes", String(nodes), "--memory-bytes", String(grant.memoryBytes),
  ],body,signal,grant,action==="solve");
  let reply: unknown;
  try { reply = JSON.parse(raw); }
  catch { throw problem("WORKER_ERROR", "无法解析配对实验回执"); }
  if (code === 1 && reply && typeof reply === "object" && "code" in reply) {
    if (reply.code === "RESOURCE_LIMIT")
      throw lockWorkerFailure(reply);
    if (reply.code==="LOCK_INVALID" && plan.rule.kind==="opponent" && "error" in reply &&
        typeof reply.error==="string" && Object.hasOwn(reasons,reply.error))
      throw problem("LOCK_INVALID",reasons[reply.error]);
    if (reply.code === "LOCK_INVALID")
      throw problem("LOCK_INVALID", "请核对原档摘要、动作、实体组合、祖先约束及节点到达");
  }
  if (code !== 0 || !reply || typeof reply !== "object" || !("result" in reply))
    throw problem("WORKER_ERROR", "配对计算失败，未登记结果");
  if(verified&&model&&pages){
    if(verified!==await inspectionSource(entry.archive,nodes,pairedCommit,signal))
      throw problem("STALE_PREVIEW","原档已发生变化，请重新预览。");
    fresh();
    pages.add(verified,model,opponentHeader.parse(reply.result),"nearby" in reply?reply.nearby:undefined);
  } else fresh();
  return reply;
}

function requireCostProtocol(r: PairedHeader) {
  if (!!r.cost.traversal !== traversalReady)
    throw problem("WORKER_ERROR", "配对工作量与已核验引擎版本不一致");
}

export function pairedWorker(run: Run, action: "preview"): Promise<PairedHeader>;
export function pairedWorker(run: Run, action: "solve"): Promise<PairedReport>;
export async function pairedWorker({ cpu, plan, signal, grant }: Run, action: "preview" | "solve") {
  if (!plan.paired) throw problem("LOCK_UNAVAILABLE", "未提供配对研究计划");
  const root=plan.root;
  const paths = [plan.path, ...plan.paired.extra.map(t => t.path), ...plan.paired.observe];
  if (paths.some(path => root.some((step, i) => step !== path[i])))
    throw problem("WINDOW_MISMATCH", "观察根必须覆盖所有锁定节点和观察点");
  const reply = await invoke({cpu,plan,signal,grant},action);
  if (action === "preview") {
    const r = pairedHeader.parse(reply.result);
    requireCostProtocol(r);
    verifyPaired(plan, r);
    return r;
  }
  const r = pairedReport.parse(unpackComparison(reply));
  requireCostProtocol(r);
  verifyPaired(plan, r, r);
  return r;
}

export function opponentWorker(run:Run<ExperimentPlan>,action:"preview"):Promise<InspectedPage>;
export function opponentWorker(run:Run<ExperimentPlan>,action:"solve"):Promise<OpponentReport>;
export async function opponentWorker(run:Run<ExperimentPlan>,action:"preview"|"solve") {
  const reply = await invoke(run,action);
  if (action==="preview") {
    const r = opponentHeader.parse(reply.result);
    verifyOpponent(run.plan,r);
    return "pageReused" in reply&&reply.pageReused===true?{...r,pageReused:true as const}:r;
  }
  const r = opponentReport.parse(reply.result);
  verifyOpponent(run.plan,r,r);
  return r;
}
