import {
  contributionSheet,
  closeReportEv,
  matchesSheet,
} from "../../contracts/research-contributions.ts";
import { problem } from "./observe.ts";

type Position = {
  studyId: string;
  path: (number | string)[];
  actor: number | null;
  kind: string;
  board: string[];
  absoluteReach: number;
  actions: string[];
  frequencies: number[] | null;
  valueMethod?: string;
  ev: (number | null)[];
};
export function requireDecision(node: Position, seat: number) {
  if (
    node.kind !== "decision" ||
    node.board.length < 4 ||
    node.actor !== seat ||
    !node.absoluteReach ||
    !node.frequencies
  )
    throw problem("REPORT_UNAVAILABLE", "需要转牌或河牌的可达决策节点与行动席");
}

// Never fill key, numeric path, seat or combo from the request on behalf
// of a reader. Compare the independently obtained strategy with its reply.
export function checkedSheet(
  node: Position,
  indices: string,
  seat: 0 | 1,
  row:
    | { combo: string; strategy: (number | null)[] | null; ev: number | null }
    | undefined,
  raw: unknown,
) {
  const result = contributionSheet.safeParse({
    ...(raw && typeof raw === "object" ? raw : {}),
    version: "coach-contributions/1",
    physicalPath: node.path,
    board: node.board,
    actions: node.actions,
    weights: row ? row.strategy : node.frequencies,
    fixed: node.valueMethod === "fixed-policy-only-not-re-solved",
  });
  const reference = row ? row.ev : node.ev[seat];
  const q = { studyId: node.studyId, path: node.path, seat, combo: row?.combo };
  if (
    !result.success ||
    result.data.path !== indices ||
    !matchesSheet(result.data, q, node.board) ||
    (reference != null && !closeReportEv(result.data.nodeEv, reference))
  )
    throw problem(
      "EVIDENCE_MISMATCH",
      "EV 构成与原档、路径、席位、手牌或分项合计不符。",
    );
  return result.data;
}
