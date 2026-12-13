import type {OfflineRiverResult,OfflineTurnView} from "../../../contracts/solver/offline-turn-source";
export type BatchCard={card:string;index:number};
export type BatchStage="waiting"|"running"|"ready"|"failed"|"cancelled";
export type BatchItem=BatchCard & {stage:BatchStage; error?:string};
export function riverLeafKey(identity:string,path:readonly number[],publicBoard:readonly string[]) {
  return JSON.stringify([identity,path,publicBoard]);
}
export function validateRiverLeaf(leaf:OfflineTurnView,result:OfflineRiverResult) {
  const dynamic=leaf.riverProtocol==="river-local-request/2";
  if(leaf.kind!=="river" || !leaf.canResolveRiver || !result.ready || result.backend!=="cuda-cfr-plus" ||
    result.schema!==(dynamic?"river-local-result/2":"river-local-result/1") ||
    result.legacyCheckOnly===dynamic || (dynamic&&result.actionProfile!=="fo10-dynamic-low-spr-v1") ||
    result.archiveManifestSha256!==leaf.identity || result.physicalBoardKey!==leaf.publicBoard.join("") ||
    !/^[a-f0-9]{64}$/.test(result.riverFrameSha256) ||
    !Array.isArray(result.path) || result.path.length!==leaf.steps.length ||
    result.path.some((p,i)=>p.action!==leaf.steps[i].action ||
      (p.card??null)!==leaf.steps[i].card ||
      (p.toCbb!==undefined&&p.toCbb!==leaf.steps[i].sizeCbb)))throw Error("RIVER_STALE_SOURCE");
  return result;
}

export async function runRiverCardQueue(
  items:readonly BatchCard[],
  signal:AbortSignal,
  isCached:(item:BatchCard)=>boolean,
  read:(item:BatchCard,signal:AbortSignal)=>Promise<void>,
  update:(item:BatchCard,stage:BatchStage,error?:string)=>void,
) {
  for (const item of items) {
    if(isCached(item)){update(item,"ready");continue;}
    if(signal.aborted){update(item,"cancelled");continue;}
    update(item,"running");
    try {
      await read(item,signal);
      update(item,signal.aborted?"cancelled":"ready");
    } catch(e) {
      update(item,signal.aborted?"cancelled":"failed",signal.aborted?undefined:String(e instanceof Error?e.message:e));
    }
  }
}
