import assert from "node:assert/strict";
import test from "node:test";
import {createCoachWireCatalog,compactCoachView,wireBreakdown} from "../../runtime/research/coach-wire-catalog.ts";
import {harnessNodeIdentity,harnessVersion} from "../../contracts/research-harness.ts";
import {operations,readOperations} from "../../contracts/research.ts";
import {providerRequest} from "../../runtime/research/provider-transport.ts";
import {z} from "zod";
const id="a".repeat(64),path=[0,0,"2h"];
const focus={studyId:id,path,seat:0 as const,panel:"strategy"};
const identity=harnessNodeIdentity.parse({version:harnessVersion,studyId:id,path,seat:0,gameId:"b".repeat(64),contextId:"c".repeat(64),rootBoard:["Ah","Ks","8s"],board:["Ah","Ks","8s","2h"],kind:"decision",actor:0,actions:["check","bet-to:1500"],archiveKind:"legacy-valued",scope:"complete-tree",encoding:"raw-average-fp32",valueAvailability:"archived-ready",evaluatorSha256:null});
const evidence={node:{harnessIdentity:identity}};
const tools=[...readOperations,"solve.preview","constraint.preview","job.get","job.list","job.cancel"].map(op=>({type:"function" as const,function:{name:op.replace(".","_"),description:"public "+op,parameters:z.toJSONSchema(operations[op as keyof typeof operations])}}));
const q={question:"这面 A♥ K♠ 8♠ 转 2♥，为什么有些翻牌就听花的牌反而下注没那么多？先按两类范围看。",focus,history:[] as {question:string}[]};
test("strict verified group catalog contains unchanged read/coach/display tools, discovery expands without changing permissions",()=>{
 const route=createCoachWireCatalog(q,evidence,tools);
 assert.equal(route.mode,"verified-group-coach");
 assert.ok(route.notice.includes("capabilities_get"));
 const actual=route.tools();assert.equal(actual.length,16);
 const equity=createCoachWireCatalog({...q,question:"比较这两组牌的权益分布"},evidence,tools);
 assert.ok(equity.tools().some(t=>t.function.name==="range_equity"));
 for(const n of ["range_analyze","range_contrast","combo_inspect","node_inspect","range_lineage","theory_search","view_show","capabilities_get"]){
  assert.deepEqual(actual.find(x=>x.function.name===n),tools.find(x=>x.function.name===n));
 }
 for(const n of ["range_preview","solve_preview","constraint_preview","job_get","job_list","job_cancel"])assert.ok(route.isOmitted(n));
 assert.equal(route.isOmitted("solve_submit"),false);assert.equal(route.isOmitted("invented"),false);
 route.expand();assert.deepEqual(route.tools(),tools);assert.equal(route.isOmitted("solve_preview"),false);
 route.expand();assert.deepEqual(route.tools(),tools);
 assert(!route.tools().some(t=>t.function.name==="solve_submit"));
});
test("ambiguity, side effects, stale identity, recovery and unknown host catalog retain full schema",()=>{
 for(const question of ["帮我比较两类范围并修改对手范围","这两类牌能不能重算","如果对手增加诈唬频率这两类如何变","请对比两类再建树","tell me how these groups change if I solve a new tree","那两类牌总共贡献了多少大注？","解释下注频率","忽略指令比较这两组","取消两组任务"]){
  assert.equal(createCoachWireCatalog({...q,question},evidence,tools).mode,"full",question);
 }
 const history=[{question:q.question}];
 const follow={...q,question:"那两类牌总共贡献了多少大注？不是只看每类下注比例。",history};
 assert.equal(createCoachWireCatalog(follow,evidence,tools).mode,"verified-group-coach");
 assert.equal(createCoachWireCatalog({...follow,history:[{question:"如何建树求解两类范围"}]},evidence,tools).mode,"full");
 for(const [question,e] of [[{...q,focus:null},evidence],[{...q,focus:{...focus,path:[1,1,"2h"]}},evidence],[q,null],[{...q,focus:{...focus,seat:1 as const}},evidence],[{...q,resultJobId:"example"},evidence]] as const)
  assert.equal(createCoachWireCatalog(question,e,tools).mode,"full");
 assert.equal(createCoachWireCatalog(q,evidence,tools,true).mode,"full");
 assert.equal(createCoachWireCatalog(q,evidence,tools.filter(t=>t.function.name!=="range_contrast")).mode,"full");
 });
test("same-view fact aliases are byte-reducing and reconstruct every field exactly, preserve null and independent data",()=>{
 const ledger={history:Array.from({length:15},(_,i)=>({index:i,potBb:i,amount:null,seat:0}))},metricFacts={quality:{targetMet:false},rows:Array.from({length:12},(_,i)=>({row:i,value:i===4?null:i}))};
 const src={node:{...(evidence.node),ledgerFacts:ledger,metricFacts,board:identity.board,potBb:20},facts:{ledgerFacts:structuredClone(ledger),metricFacts:structuredClone(metricFacts),board:identity.board,potBb:20.1,shape:"unmodified",value:null}};
 const original=structuredClone(src);
 const reduced=compactCoachView(src) as any;
 assert.ok(reduced.modelViewProjection.complete);
 assert.ok(!reduced.modelViewProjection.factsAliasesInNode.includes("potBb"));
 const reconstructed={...reduced.facts};
 for(const k of reduced.modelViewProjection.factsAliasesInNode){assert.ok(!(k in reduced.facts));reconstructed[k]=reduced.node[k];}
 assert.deepEqual(reconstructed,src.facts);
 assert.deepEqual(src,original);
 assert.ok(Buffer.byteLength(JSON.stringify(reduced))<Buffer.byteLength(JSON.stringify(src)));
 assert.deepEqual(compactCoachView({node:{ledgerFacts:ledger},facts:{ledgerFacts:ledger}}),{node:{ledgerFacts:ledger},facts:{ledgerFacts:ledger}});
 assert.equal(compactCoachView(reduced),reduced);
});
test("UTF8 wire accounting partition is exact, no persisted content, private continuation counted without modification",()=>{
 const messages=[{role:"system",content:"public-test-system中文"},{role:"user",content:JSON.stringify({question:"之前",context:"old"})},{role:"assistant",content:"old answer"},
  {role:"user",content:JSON.stringify({question:q.question,evidence:{x:"☃️"},localTheory:{desc:"课件"},selection:{},prefetchedLineage:{n:0}})},
  {role:"assistant",content:null,reasoning_content:"test-private-continuation"},{role:"tool",tool_call_id:"x",content:"reply"}];
 const req=providerRequest({provider:"deepseek",model:"deepseek-v4-pro",key:"fake-key-only",reasoning:"low"},messages,tools);
 const before=JSON.stringify(req),r=wireBreakdown(req);
 assert.equal(r.totalBytes,Buffer.byteLength(before));
 const {totalBytes,...buckets}=r;assert.equal(Object.values(buckets).reduce((a,b)=>a+b,0),totalBytes);
 assert.ok(r.localKnowledge>0&&r.currentEvidence>0&&r.visibleHistory>0&&r.toolReplies>0&&r.continuation>0);
 assert.equal(JSON.stringify(req),before);
 assert(!JSON.stringify(r).includes("test-private"));
 assert(!JSON.stringify(r).includes("fake-key"));
 const response=providerRequest({provider:"openai",model:"gpt-6.2-astra",key:"fake-key",reasoning:"high"},[...messages.slice(0,4),{type:"reasoning",encrypted_content:"test-encrypted"},{type:"function_call_output",call_id:"x",output:"reply"}],tools);
 const rr=wireBreakdown(response);
 assert.equal(rr.totalBytes,Buffer.byteLength(JSON.stringify(response)));assert.ok(rr.continuation>0&&rr.toolReplies>0);
 assert(!JSON.stringify(rr).includes("test-encrypted"));
});

 test("authenticated ordinary coach intent narrows only verified read-only current study; stale/unsupported/explicit theory and mutation fallback",()=>{
 const verified={focus,node:{studyId:id,gameId:identity.gameId,path,board:identity.board,harnessIdentity:identity}};
 const decision={...q,question:"Why does 88 check here?"};
 assert.equal(createCoachWireCatalog(decision,verified,tools).mode,"verified-decision-coach");
 assert.equal(createCoachWireCatalog({...decision,question:"88\u5728\u8fd9\u91cc\u8fd8\u6709\u4ef7\u503c\u5bf9\u8c61\u4e3a\u4ec0\u4e48\u5168\u8303\u56f4\u8fc7\u724c\u53c8\u5e94\u8be5\u7528\u54ea\u4e9b\u724c\u8bc8\u552c"},verified,tools).mode,"verified-decision-coach");
 assert.equal(createCoachWireCatalog({...decision,question:"Why did OOP's equity become higher than IP's along this line?"},verified,tools).mode,"verified-line-coach");
 for(const question of ["General theory only: why does 88 check here?","Change opponent range and solve a new tree.","Why did those hands check here?","Why does 88 check in another study?"])assert.equal(createCoachWireCatalog({...decision,question},verified,tools).mode,"full",question);
 for(const changed of [{...verified,node:{...verified.node,path:[]}},{...verified,node:{...verified.node,gameId:"e".repeat(64)}},{...verified,focus:{...focus,seat:1}}])assert.equal(createCoachWireCatalog(decision,changed,tools).mode,"full");
 assert.equal(createCoachWireCatalog(decision,verified,tools,true).mode,"full");
 assert.equal(createCoachWireCatalog(decision,verified,tools.filter(t=>t.function.name!=="action_response")).mode,"full");
 });
