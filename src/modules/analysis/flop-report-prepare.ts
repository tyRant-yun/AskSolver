import type { Ref } from "./domain";
import type { RealCase, RealSolution, RealSpec, RealTool } from "./real-domain";

export type FlopReportCall = <T>(
  tool: RealTool | "artifact_inspect" | "range_get",
  input?: Record<string, unknown>,
) => Promise<T>;
export type FlopJobBudget = 20 | 60;

export async function loadFlopMother(
  call: FlopReportCall,
  solution: RealSolution,
  active: () => boolean,
) {
  const refId = (ref: Ref) => ref.id + "@" + ref.version;
  const baseSpec = await call<RealSpec>("artifact_inspect", {
    artifactId: refId(solution.spec),
  });
  const source = await call<RealCase>("artifact_inspect", {
    artifactId: refId(baseSpec.situation),
  });
  if (!active()) throw Error("已停止预检");
  if (
    baseSpec.ref.contentHash !== solution.spec.contentHash ||
    source.ref.contentHash !== baseSpec.situation.contentHash ||
    source.board.length !== 3 ||
    !source.turn ||
    baseSpec.constraints.kind !== "none"
  )
    throw Error("仅可从同一固定、无锁 HU 翻牌规格复制母范围");
  async function weights(ref: Ref) {
    let cursor: string | undefined;
    const out: Record<string, number> = {};
    do {
      if (!active()) throw Error("已停止预检");
      const page = await call<{
        ref: Ref;
        items: { combo: string; weight: number }[];
        nextCursor?: string;
      }>("range_get", { rangeId: refId(ref), limit: 200, cursor });
      if (page.ref.contentHash !== ref.contentHash)
        throw Error("母范围版本变化");
      for (const item of page.items)
        if (item.weight > 0) out[item.combo] = item.weight;
      cursor = page.nextCursor;
    } while (cursor);
    return out;
  }
  const ranges = await Promise.all(baseSpec.ranges.map(weights));
  if (!active()) throw Error("已停止预检");
  return { source, ranges, baseSpec };
}
export async function prepareFlopJob(
  call: FlopReportCall,
  mother: Awaited<ReturnType<typeof loadFlopMother>>,
  board: string[],
  budget: FlopJobBudget,
  active: () => boolean,
) {
  const { source, ranges, baseSpec } = mother;
  if (!active()) throw Error("已停止预检");
  const c = await call<RealCase>("real_case_create", {
    name: "翻牌样本 · " + board.join(" "),
    board,
    ranges,
    pot: source.pot,
    stack: source.stack,
    betPercent: source.betPercent,
    turn: source.turn,
  });
  if (!active()) throw Error("已停止预检");
  const spec = await call<RealSpec>("real_spec_create", {
    caseId: c.ref.id,
    allowFlopBoardBlocking: true,
    targetNashConvPotFraction: baseSpec.targetNashConvPotFraction,
    maxIterations: budget === 20 ? 100 : 500,
    maxSeconds: budget,
  });
  if (!active()) throw Error("已停止预检");
  const preflight = await call<{
    supported: boolean;
    reason?: string;
    estimatedBytes?: number;
  }>("real_preflight", { specId: spec.ref.id });
  if (!active()) throw Error("已停止预检");
  if (!preflight.supported || preflight.estimatedBytes === undefined)
    throw Error(preflight.reason || "原生引擎未能预检此牌面");
  return { spec, bytes: preflight.estimatedBytes };
}
