import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { z } from "zod";
import type { ExperimentPlan } from "../../contracts/research-opponent.ts";
import { opponentHeader, type OpponentHeader } from "../../contracts/research-opponent-report.ts";
import { archivePublicationIdentity, M } from "../analysis/managed-studies.ts";
import { hash } from "../store.ts";
import { problem } from "./observe.ts";
import { verifyOpponent } from "./opponent-evidence.ts";
import { lockLimit } from "./lock-budget.ts";

// A cache miss always runs the original worker. Only amortize small complete
// reads: rehashing a multi-GiB source would defeat a narrow physical window.
const maxVerification = 8*M;
const capacity = 2*M;
const lifetime = 90_000;
const candidate = z.strictObject({
  axis:z.enum(["offset","siteOffset"]), start:z.number().int().positive().safe(),
  result:opponentHeader,
});
export type InspectedPage = OpponentHeader & { pageReused?:true };

export async function inspectionSource(file:string, nodes:number, engine:string, signal:AbortSignal) {
  signal.throwIfAborted();
  const identity=archivePublicationIdentity(file);
  const size=Number(identity.size);
  if (!Number.isSafeInteger(size)||size<1||size>maxVerification) return;
  const digest=createHash("sha256");
  let observed=0;
  for await (const data of createReadStream(file,{signal,start:0,end:size-1,highWaterMark:65536})){
    digest.update(data);
    observed+=data.length;
  }
  signal.throwIfAborted();
  if(observed!==size||hash(identity)!==hash(archivePublicationIdentity(file)))
    throw problem("STALE_PREVIEW","原档已发生变化，请重新预览。");
  return hash({identity,nodes,engine,content:digest.digest("hex")});
}

// Scoped to one lock service, never persisted. No admission, authorization,
// intentId, previewId, executable state or solver result is cached.
export class InspectionPages {
  private readonly entries=new Map<string,{bytes:Buffer;expires:number}>();
  private used=0;

  clear(){
    this.entries.clear();
    this.used=0;
  }
  private evict(key:string){
    this.used-=this.entries.get(key)?.bytes.length??0;
    this.entries.delete(key);
  }

  get(source:string,plan:ExperimentPlan,grant:number):OpponentHeader|undefined {
    const key=hash({source,plan});
    const item=this.entries.get(key);
    if(!item)return;
    if(item.expires<=performance.now()){this.evict(key);return;}
    const page=opponentHeader.parse(JSON.parse(item.bytes.toString("utf8")));
    verifyOpponent(plan,page);
    const required=page.cost.estimatedBytes+page.cost.estimatedReaderBytes;
    if(required>grant)throw lockLimit("ceiling",required,grant);
    return {...page,openMs:0,workerMs:0,buildMs:0,classifyMs:0};
  }

  add(source:string,plan:ExperimentPlan,page:OpponentHeader,nearby:unknown){
    verifyOpponent(plan,page);
    const put=(p:ExperimentPlan,r:OpponentHeader)=>{
      const key=hash({source,plan:p});
      const bytes=Buffer.from(JSON.stringify(r));
      if(bytes.length>capacity)return;
      this.evict(key);
      for(const previous of this.entries.keys()){
        if(this.used+bytes.length<=capacity)break;
        this.evict(previous);
      }
      this.used+=bytes.length;
      this.entries.set(key,{bytes,expires:performance.now()+lifetime});
    };
    put(plan,page);
    if(!Array.isArray(nearby)||nearby.length>2)return;
    for(const raw of nearby){
      const parsed=candidate.safeParse(raw);
      if(!parsed.success)continue;
      const {axis,start,result}=parsed.data;
      const old=axis==="offset"?page.inspection:page.selection;
      if(!old)continue;
      const next="rows" in old?old.offset+old.rows.length:old.siteOffset+old.sites.length;
      if(next!==start||result.constraintSha256!==page.constraintSha256||
        result.modelSha256!==page.modelSha256||hash(result.cost)!==hash(page.cost)||
        result.gameId!==page.gameId||result.contextId!==page.contextId) continue;
      const target={...plan,rule:{...plan.rule,inspect:{...plan.rule.inspect,[axis]:start}}};
      verifyOpponent(target,result);
      put(target,result);
    }
  }
}
