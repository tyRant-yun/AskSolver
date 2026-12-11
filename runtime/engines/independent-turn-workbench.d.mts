import type { IndependentTurnReview } from "../analysis/real-service.ts";
import type { IndependentArchiveRequest } from "./independent-schema8.mjs";

export function mountIndependentTurnReview(workspaceId:string,request:IndependentArchiveRequest):IndependentTurnReview;
import type { RealSolution, RealInputs } from "../../src/modules/analysis/real-domain.ts";
import type { GeneralPostflopPage } from "../../contracts/solver/general-postflop.ts";
export function reopenIndependentTurnWorkbench(request:IndependentArchiveRequest): {
  audit:{rounds:number;halfNashConvCbb:number};
  query(solution:Pick<RealSolution,"ref"|"metricDefinition">,filter:RealInputs["real_turn_solution_query"]):unknown;
  page(path:unknown,selection:unknown):GeneralPostflopPage;
};
