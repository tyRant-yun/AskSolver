import type { TurnPath } from "../../../contracts/solver/turn";
import type { RealSolution, RealTool } from "./real-domain";

type Read = <T>(tool: RealTool, input?: Record<string, unknown>) => Promise<T>;
type NodePage = {
  solution: { contentHash: string };
  node: {
    path: TurnPath;
    board: string[];
    kind: string;
    actor: 0 | 1 | null;
    actions: string[];
    potBb: number;
    investedBb: number[];
  };
  aggregate: { denominator: number };
};
type ActionStep = {
  actor: 0 | 1;
  action: string;
  potBb: number;
  investedBb: number[];
};
export type FlopActionTrace = ActionStep[];

const equivalentPath = (a: TurnPath, b: TurnPath) =>
  a.length === b.length &&
  a.every((step, index) => {
    const other = b[index];
    return (
      step.kind === "action" &&
      other.kind === "action" &&
      step.index === other.index
    );
  });

function reader(
  call: Read,
  solution: RealSolution,
  board: string[],
  cancelled: () => boolean,
) {
  const key = (cards: string[]) => [...cards].sort().join("");
  return async (path: TurnPath) => {
    if (cancelled()) throw Error("行动线读取已取消");
    const page = await call<NodePage>("real_turn_solution_query", {
      solutionId: solution.ref.id,
      path,
      player: 0,
      limit: 1,
    });
    if (cancelled()) throw Error("行动线读取已取消");
    if (
      page.solution.contentHash !== solution.ref.contentHash ||
      !equivalentPath(path, page.node.path) ||
      page.node.board.length !== 3 ||
      key(page.node.board) !== key(board) ||
      !Number.isFinite(page.aggregate?.denominator) ||
      page.aggregate.denominator < 0 ||
      !Number.isFinite(page.node.potBb) ||
      page.node.investedBb.some((value) => !Number.isFinite(value))
    )
      throw Error("牌面、固定解、路径或真实到达质量不匹配");
    return page;
  };
}

export function flopLineCoverage(
  boardCoverage: number,
  rootMass: number,
  nodeMass: number,
) {
  if (
    !Number.isFinite(boardCoverage) ||
    boardCoverage < 0 ||
    boardCoverage > 1 ||
    !Number.isFinite(rootMass) ||
    !Number.isFinite(nodeMass) ||
    rootMass <= 0 ||
    nodeMass < 0 ||
    nodeMass / rootMass > 1 + 0.00001
  )
    throw Error("行动线到达质量超出概率范围");
  const reach = Math.min(1, nodeMass / rootMass);
  return { reach, coverage: boardCoverage * reach };
}

export async function readFlopActionTrace(
  call: Read,
  solution: RealSolution,
  board: string[],
  path: TurnPath,
  cancelled: () => boolean,
): Promise<FlopActionTrace> {
  if (path.length > 16 || path.some((step) => step.kind !== "action"))
    throw Error("只能比较翻牌圈的等价行动线");
  const read = reader(call, solution, board, cancelled);
  const trace: FlopActionTrace = [];
  for (let i = 0; i < path.length; i++) {
    const { node } = await read(path.slice(0, i));
    const step = path[i];
    if (
      node.kind !== "decision" ||
      node.actor === null ||
      step.kind !== "action" ||
      !node.actions[step.index]
    )
      throw Error("锚点行动线不是可验证的翻牌决策");
    trace.push({
      actor: node.actor,
      action: node.actions[step.index],
      potBb: node.potBb,
      investedBb: node.investedBb,
    });
  }
  return trace;
}

export async function resolveFlopTrace(
  call: Read,
  solution: RealSolution,
  board: string[],
  boardCoverage: number,
  trace: FlopActionTrace,
  cancelled: () => boolean,
) {
  const read = reader(call, solution, board, cancelled);
  const path: TurnPath = [];
  let page = await read(path);
  const root = page.aggregate.denominator;
  for (const expected of trace) {
    const { node } = page;
    const choices = node.actions.flatMap((action, index) =>
      action === expected.action ? [index] : [],
    );
    if (
      node.actor !== expected.actor ||
      node.kind !== "decision" ||
      choices.length !== 1 ||
      node.potBb !== expected.potBb ||
      JSON.stringify(node.investedBb) !== JSON.stringify(expected.investedBb)
    )
      throw Error("此牌面没有可对照的行动、行动方和筹码原点");
    path.push({ kind: "action", index: choices[0] });
    page = await read([...path]);
  }
  if (page.node.kind !== "decision") throw Error("行动线最后一步不是翻牌决策");
  return {
    path,
    ...flopLineCoverage(boardCoverage, root, page.aggregate.denominator),
  };
}
