import {allCombos} from "../../src/modules/analysis/content.ts";
import {ref} from "../store.ts";
import {turnPathSchema} from "../../contracts/solver/turn.ts";
import {generalPostflopPageSchema} from "../../contracts/solver/general-postflop.ts";
import {completeNodePage} from "../analysis/complete-node-page.ts";
import {projectTurnPage,turnSelection} from "../analysis/turn-query.ts";
import {reopenIndependentTurnIndex} from "./independent-schema8.mjs";

/** The same page contract as the workbench, on an authenticated new-only turn archive. */
export function reopenIndependentTurnWorkbench(request) {
  const {index,audit}=reopenIndependentTurnIndex(request);
  if(request.input.board.length===3) index.requireQueryCapacity();
  const canonical=new Set(allCombos);
  const ranges=request.input.ranges.map(row=>Object.fromEntries(Object.entries(row).map(([combo,w])=>
    [canonical.has(combo)?combo:combo.slice(2)+combo.slice(0,2),w])));
  const pageInput={...request.input,ranges};
  function read(rawPath) {
      const path=turnPathSchema.parse(rawPath), labels=[];
      for(const step of path) {
        const node=index.lookup(labels);
        if(step.kind==="action") {
          if(node.kind!=="act" || step.index>=node.actions.length) throw Error("VALIDATION_ERROR: action does not exist");
          labels.push(node.actions[step.index]);
        } else {
          if(node.kind!=="chance" || !node.cards.includes(step.card)) throw Error("VALIDATION_ERROR: card cannot be dealt");
          labels.push(step.card);
        }
      }
      return index.getCompleteNode(labels,path);
  }
  function checkedPage(node, selection) {
    if(selection?.player!==0 && selection?.player!==1) throw Error("VALIDATION_ERROR: invalid player");
    return generalPostflopPageSchema.parse(completeNodePage(node,8,selection));
  }
  return {
    audit,
    page(rawPath,selection) {
      return checkedPage(read(rawPath),selection);
    },
    // Called after the existing real-query command has validated filters and solution identity.
    query(solution, filter) {
      const node=read(filter.path);
      const selection=turnSelection(pageInput,node.privateCards,filter);
      return projectTurnPage(solution,pageInput,filter,selection,checkedPage(node,selection.selection));
    },
  };
}

/** Programmatically mounted local review only; not an installer or a saved-study publisher. */
export function mountIndependentTurnReview(workspaceId, request) {
  const workbench=reopenIndependentTurnWorkbench(request);
  const identity={workspaceId,archiveSha256:request.receipt.archiveSha256,sourceInputHash:request.receipt.sourceInputHash};
  const solution={ref:ref("real-solution",identity,"independent-turn-"+identity.archiveSha256),
    metricDefinition:{unit:"bb",origin:"current-node",invested:"sunk",uncalledRefund:"included-in-terminal-ev",
      rake:"none",distribution:"compatible-joint-weights-conditioned-on-path",
      quality:"unraked-nashconv-equals-two-times-native-exploitability"}};
  return {workspaceId,solution:solution.ref,query:filter=>workbench.query(solution,filter)};
}
