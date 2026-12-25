import type { Cpu } from "./observe.ts";
import { policySolvePlan } from "../../contracts/research-solve.ts";
import type { SolvePlan } from "../../contracts/research-solve.ts";
import { problem } from "./observe.ts";

type Street = "flop" | "turn" | "river";
type StorageCapabilities = {
  storageTargets?: readonly string[];
  policyStartStreets?: readonly string[];
};
/** Only capabilities returned by the authenticated compactTrial manifest are
 * accepted. A reader alone (including a legacy/import host) is not a producer. */
export function policySolveStreets(cpu?: Cpu): Street[] {
  if(!cpu?.solveSource||!cpu.host.policyHost) return [];
  const features=(cpu as Cpu & {features?:Readonly<StorageCapabilities>}).features;
  if(!features?.storageTargets?.includes("policy-lossless-1")) return [];
  // Previous authenticated policy capability was flop-only.
  const supplied=features.policyStartStreets??["flop"];
  return (["flop","turn","river"] as const).filter(x=>supplied.includes(x));
}
export function policySolveStreet(plan: Pick<SolvePlan,"board">): Street {
  return plan.board.length===3?"flop":plan.board.length===4?"turn":"river";
}
export function requirePolicySolve(cpu:Cpu,plan:SolvePlan) {
  const parsed=policySolvePlan.safeParse(plan);
  if(!parsed.success)
    throw problem("POLICY_STORAGE_REQUIRED","新研究必须明确选择完整策略档；旧值档仅供读取。");
  if(!policySolveStreets(cpu).includes(policySolveStreet(parsed.data)))
    throw problem("SOLVE_UNAVAILABLE","当前已认证的 CPU 主机不支持该起始街的完整策略档。");
  return parsed.data;
}
export const newNodeLockUnavailable =
  "Node Lock 暂不能发布完整策略档，已有 Node Lock 结果仍可读取。新实验暂不可提交。";
