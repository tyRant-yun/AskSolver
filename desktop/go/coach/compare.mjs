// Test-only bridge. Bundle with the existing Product dev dependencies when
// the isolated worktree has no node_modules. All fetches stay in memory.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { askAgent } from "../../../src/modules/analysis/agent-client.ts";
import { readProvider } from "../../../runtime/research/provider-transport.ts";
import { hash } from "../../../runtime/store.ts";
import { operations } from "../../../contracts/research.ts";

const fixture = name => readFileSync(join(process.env.AS_COACH_WIRE, name));
const config = { provider: "compatible", key: "", endpoint: "http://127.0.0.1:3100/chat/completions", model: "scripted" };
const standardFocus = { studyId: "a".repeat(64), path: [0,0,"Ac"], panel: "strategy", combo: "7d7h", seat: 0 };
function fragmented(b, type) {
  return new Response(new ReadableStream({
    start(controller) {
      // UTF-8, JSON escapes, CRLF and NDJSON delimiters can all split.
      for (let i=0;i<b.length;i+=7) controller.enqueue(b.subarray(i,i+7));
      controller.close();
    },
  }), { headers: { "content-type": type } });
}
const provider = (name, onText) => readProvider(
  fragmented(fixture(name), name.endsWith(".sse") ? "text/event-stream" : "application/json"),
  name.startsWith("responses") ? { provider: "openai", model: "scripted", reasoning: "low" } : config,
  onText,
);
async function replay(name, finalState, changed=false,focus=standardFocus,parentAttempt) {
  const bytes = fixture(name + ".ndjson");
  const frames = bytes.toString().trim().split("\n").map(line=>JSON.parse(line));
  const { conversation,turn } = frames[0].attempt;
  const drafts=[], activities=[], attempts=[];
  const original = globalThis.fetch;
  const uuid = crypto.randomUUID;
  crypto.randomUUID = () => turn;
  globalThis.fetch = async (url,init) => {
    if (url === "/api/analysis/session") return Response.json({token:"scripted"});
    assert.equal(url,"/api/research/agent");
    const body=JSON.parse(init.body);
    assert.equal(body.request.turn,turn);
    assert.equal(body.conversation,conversation);
    assert.equal(body.parentAttempt,parentAttempt);
    return fragmented(bytes,"application/x-ndjson; charset=utf-8");
  };
  let result;
  try {
    const pending=askAgent(
      { config, focus, question:"只使用本轮已核实的证据。", history:[] },
      new AbortController().signal, ()=>{},
      {current:()=>changed?{...focus,combo:"AdKs"}:focus,show:()=>assert.fail("unexpected projection")},
      event=>activities.push(event),text=>drafts.push(text),performance.now(),
      { conversation,parentAttempt,attempt:a=>attempts.push(a) },
    );
    if(changed) await assert.rejects(pending,/旧位置|old reply/);
    else if(finalState==="cancelled") await assert.rejects(pending,/CANCELLED/);
    else if(finalState==="failed") await assert.rejects(pending,/STALE_CONTEXT/);
    else result=await pending;
  } finally {
    globalThis.fetch=original;
    crypto.randomUUID=uuid;
  }
  assert.deepEqual(attempts.map(a=>a.state),["running",finalState]);
  assert.deepEqual(activities,frames.filter(e=>e.type==="activity").map(e=>e.activity));
  assert.deepEqual(drafts,changed?[]:frames.filter(e=>e.type==="draft").map(e=>e.text));
  if(result) {
    assert.deepEqual(result,frames.at(-1).result);
    assert.deepEqual(result.trace.budget,attempts.at(-1).budget);
  }
  console.log(JSON.stringify({name,changed,frames:frames.length,bytes:bytes.length,drafts:drafts.length,finalState,verified:attempts.at(-1).coverage.verified.length}));
  return {result,drafts,attempt:attempts.at(-1)};
}
async function comparePolicy(){
  const values=JSON.parse(fixture("w1-values.json"));
  const strategy=JSON.parse(fixture("w1-strategy.json"));
  const {studyId,path,seat,board}=values.node.harnessIdentity;
  const focus={studyId,path,seat,combo:values.combo,panel:"strategy"};
  const broken=await replay("w1-broken","partial",false,focus);
  assert.equal(broken.attempt.recovery,"explicit-continue");
  assert.equal(broken.attempt.failure,"provider-network-unknown-spend");
  assert.equal(broken.attempt.budget.providerRequests,2);
  assert(!broken.result.answer.includes("尚未完成的草稿"));
  const preview=JSON.parse(fixture("w1-preview.json"));
  assert.equal(preview.evidence.receiptSha256,hash(strategy));
  assert.equal(preview.evidence.identity.valueAvailability,"deferred");
  assert.equal(preview.strategy.ev,null);
  assert.equal(preview.strategy.eq,null);
  const resumed=await replay("w1-resumed","complete",false,focus,broken.attempt.attempt);
  const a=resumed.attempt;
  assert.notEqual(a.viewRevision,broken.attempt.viewRevision);
  assert.equal(a.budget.providerRequests,1);
  assert.equal(a.budget.localReads,1);
  assert.equal(a.evidence[0].receiptSha256,hash(values));
  assert.equal(a.evidence[0].querySha256,hash({studyId,path,seat,combo:focus.combo,includeValues:true}));
  assert.deepEqual(a.evidence[0].identity,values.node.harnessIdentity);
  assert.deepEqual(resumed.result.trace.events[0].references,[{studyId,path,seat,combo:values.combo}]);
  const v=resumed.result.visuals[0];
  assert.deepEqual(v.board,board);
  for(const key of ["ev","eq","actionEv","strategy"])assert.deepEqual(v[key],values[key]);
  assert.equal(v.eq,0);
  assert.notEqual(v.actionEv[0],0);
  const missing=await replay("w1-missing","partial",false,focus);
  assert.equal(missing.result.visuals[0].ev,null);
  assert.equal(missing.result.visuals[0].eq,null);
  assert.equal(missing.attempt.budget.providerRequests,1);
  const limited=await replay("w1-length","partial",false,focus);
  assert.equal(limited.attempt.failure,"provider-length");
  assert.equal(limited.attempt.budget.providerRequests,2);
  assert(!limited.result.answer.includes("草稿"));
  const wrong=await replay("w1-evaluator","partial",false,focus);
  assert.deepEqual(wrong.result.visuals,[]);
  await replay("w1-stop","cancelled",false,focus);
  await replay("w1-switch","failed",false,focus);
  await replay("w1-resumed","complete",true,focus,broken.attempt.attempt);

  // Render the current Product card. Only the final micro-gap case is
  // synthetic and detached from the recorded provenance and real receipts.
  const {createElement}=await import("react");
  const {renderToStaticMarkup}=await import("react-dom/server");
  const {AgentEvidence}=await import("../../../src/modules/analysis/AgentEvidence.tsx");
  const render=visual=>renderToStaticMarkup(createElement(AgentEvidence,{
    v:visual,focus,display:{current:()=>focus},disabled:false,edit:()=>{},
  }));
  assert.match(render(v),/(?:手牌权益|Hand equity)<\/span><b>0(?:\.0)?%<\/b>/);
  assert.match(render(missing.result.visuals[0]),/(?:手牌权益|Hand equity)<\/span><b>—<\/b>/);
  const tiny=render({...v,actionEv:[1,1.0000001]});
  assert.match(tiny,/微差不能判定|tiny gap alone cannot establish a mistake/);
  assert.match(tiny,/&lt;0\.000001/);
  console.log("PASS W1: receipt, deferred vs EQ=0, action EV",v.actionEv[0],"and separate synthetic gap 1e-7 bb");
}
async function main(){
  if(process.argv.includes("--policy"))return comparePolicy();
  const tools=await provider("tools.sse");
  assert.deepEqual(tools.tool_calls.map(x=>x.id),["a","b"]);
  const first=await replay("complete","complete");
  const drafts=[];
  const final=await provider("complete.sse",text=>drafts.push(text));
  assert.equal(first.result.answer,final.content);
  assert.deepEqual(first.drafts,drafts);
  for(const [index,call] of tools.tool_calls.entries()){
    const op=call.function.name.replace("_",".");
    const query=operations[op].parse(JSON.parse(call.function.arguments));
    const raw=JSON.parse(fixture(call.id+".receipt.json"));
    const ref=first.attempt.evidence[index];
    assert.equal(ref.operation,op);
    assert.equal(ref.querySha256,hash(query));
    assert.equal(ref.receiptSha256,hash(raw));
    assert.equal(first.result.trace.events[index].receiptSha256,ref.receiptSha256);
    assert.deepEqual(ref.identity,(raw.node??raw).harnessIdentity);
  }
  assert.equal(first.result.visuals[0].ev,null);
  assert.equal(first.result.visuals[1].ev,0);
  assert.equal(first.result.visuals[1].eq,0.25);
  const broken=await replay("broken","partial");
  await assert.rejects(provider("broken.sse"));
  assert.equal(broken.attempt.failure,"provider-network-unknown-spend");
  assert.deepEqual(broken.attempt.evidence,first.attempt.evidence);
  assert(!broken.result.answer.includes(final.content));
  const missing=await replay("missing","partial");
  assert.equal(missing.result.visuals[1].ev,0);
  assert.equal(missing.result.visuals[1].eq,null);
  assert(missing.attempt.coverage.missing.includes("NUMERIC_UNAVAILABLE"));
  const stopped=await replay("stop","cancelled");
  assert.deepEqual(stopped.drafts,["首段"]);
  const retry=await replay("retry","complete");
  assert.equal(retry.result.answer,(await provider("retry.json")).content);
  assert.equal(retry.result.trace.budget.inputTokens,9);
  const responses=await replay("responses","complete");
  assert.equal(responses.result.answer,(await provider("responses.sse")).content);
  await replay("switch","failed");
  await replay("complete","complete",true);
  console.log("PASS: Product readProvider, askAgent, operations and canonical receipt hashes");
}
main().catch(error=>{console.error(error);process.exitCode=1});
