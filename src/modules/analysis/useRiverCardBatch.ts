import {useEffect,useRef,useState} from "react";
import type {OfflineRiverResult,OfflineTurnView} from "../../../contracts/solver/offline-turn-source";
import {connectAnalysis} from "./client";
import {riverLeafKey,runRiverCardQueue,validateRiverLeaf,type BatchItem} from "./river-card-batch";

const resultLimit=160*1024**2;
export async function requestRiverLeaf(leaf:OfflineTurnView,study:string,profile:string|null,signal:AbortSignal,runtimeToken?:string) {
  const q=new URLSearchParams({board:study,path:leaf.path.join("."),identity:leaf.identity});
  if(profile!==null)q.set("profile",profile);
  const token=runtimeToken??(await connectAnalysis()).token;
  const response=await fetch("/api/analysis/offline-turn/river?"+q,{
    method:"POST",headers:{"X-Riverline-Session":token},signal,cache:"no-store",
  });
  const result=await response.json() as OfflineRiverResult & {code?:string};
  if(!response.ok)throw Error(result.code??"RIVER_PROVIDER_FAILED");
  if(response.headers.get("X-Riverline-Frame-SHA256")!==result.riverFrameSha256)
    throw Error("RIVER_FRAME_ATTESTATION_MISMATCH");
  return validateRiverLeaf(leaf,result);
}
function familyOf(view:OfflineTurnView) {
  return riverLeafKey(view.identity,view.kind==="river"?view.path.slice(0,-1):view.path,view.publicBoard.slice(0,4));
}
type State={family:string;active:boolean;items:BatchItem[];reason?:string};

export function useRiverCardBatch(view:OfflineTurnView|undefined,loading:boolean,study:string,profile:string|null) {
  const [state,setState]=useState<State>();
  const [revision,setRevision]=useState(0);
  const active=useRef<{family:string;controller:AbortController}|undefined>(undefined);
  const cache=useRef(new Map<string,{result:OfflineRiverResult;bytes:number;family:string}>());
  const bytes=useRef(0);
  const family=view&&((view.kind==="chance"&&view.publicBoard.length===4)||view.kind==="river")?familyOf(view):undefined;
  useEffect(()=>()=>{
    active.current?.controller.abort();
    active.current=undefined;
  },[]);
  useEffect(()=>{
    if(loading || active.current?.family===family)return;
    active.current?.controller.abort();
  },[family,loading]);

  function get(leaf:OfflineTurnView|undefined){
    if(!leaf||leaf.kind!=="river")return;
    return cache.current.get(riverLeafKey(leaf.identity,leaf.path,leaf.publicBoard))?.result;
  }
  function remember(leaf:OfflineTurnView,result:OfflineRiverResult,notify=true) {
    validateRiverLeaf(leaf,result);
    const key=riverLeafKey(leaf.identity,leaf.path,leaf.publicBoard);
    if(cache.current.has(key))return;
    const size=2*JSON.stringify(result).length;
    if(bytes.current+size>resultLimit)throw Error("RIVER_BATCH_CACHE_LIMIT");
    cache.current.set(key,{result,bytes:size,family:familyOf(leaf)});
    bytes.current+=size;
    if(notify)setRevision(n=>n+1);
  }
  function cancel(){active.current?.controller.abort();}
  async function start() {
    if(!view || view.kind!=="chance" || !view.riverBatch?.length || !family || active.current)return;
    const source=view, cards=view.riverBatch, controller=new AbortController(), signal=controller.signal;
    // Save only this line's bounded results plus whatever this user already solved on it.
    for(const [k,v] of cache.current)if(v.family!==family){bytes.current-=v.bytes;cache.current.delete(k);}
    active.current={family,controller};
    const keyFor=(item:{card:string;index:number})=>riverLeafKey(source.identity,[...source.path,item.index],[...source.publicBoard,item.card]);
    const items:BatchItem[]=cards.map(item=>({...item,stage:cache.current.has(keyFor(item))?"ready":"waiting"}));
    setState({family,active:true,items});
    const update=(item:{card:string;index:number},stage:BatchItem["stage"],error?:string)=>{
      if(active.current?.controller!==controller)return;
      setState(prev=>prev?.family===family ? {...prev,items:prev.items.map(x=>x.index===item.index?{...x,stage,error}:x)} : prev);
    };
    try {
      const connection=await connectAnalysis();
      await runRiverCardQueue(items,signal,item=>cache.current.has(keyFor(item)),async(item)=>{
        const path=[...source.path,item.index];
        const q=new URLSearchParams({board:study,path:path.join(".")});
        if(profile!==null)q.set("profile",profile);
        const res=await fetch("/api/analysis/offline-turn?"+q,{signal,cache:"no-store"});
        if(!res.ok)throw Error("RIVER_CHILD_UNAVAILABLE");
        const leaf=await res.json() as OfflineTurnView;
        if(leaf.sourceKind!=="offline-turn-policy/1"||leaf.key!==study||leaf.identity!==source.identity||
          riverLeafKey(leaf.identity,leaf.path,leaf.publicBoard)!==keyFor(item))throw Error("RIVER_CHILD_STALE");
        const result=await requestRiverLeaf(leaf,study,profile,signal,connection.token);
        if(signal.aborted)return;
        try {remember(leaf,result);}
        catch(e){
          if(String(e).includes("RIVER_BATCH_CACHE_LIMIT")){
            setState(prev=>prev?.family===family?{...prev,reason:"RIVER_BATCH_CACHE_LIMIT"}:prev);
            controller.abort();
          }
          throw e;
        }
      },update);
    } catch(e) {
      for(const item of items)if(!cache.current.has(keyFor(item)))
        update(item,signal.aborted?"cancelled":"failed",String(e instanceof Error?e.message:e));
    } finally {
      if(active.current?.controller===controller){
        active.current=undefined;
        setState(prev=>prev?.family===family ? {...prev,active:false}:prev);
      }
    }
  }
  const current=state?.family===family?state:undefined;
  return {current,start,cancel,get,remember,revision};
}
