import assert from "node:assert/strict";
import test from "node:test";
import {isolatedCoach,reply,answer,calls,tool} from "./local-harness-fixture.ts";

test("local harness: same real HTTP session protocol with synthetic rows and scripted providers",async()=>{
  let original=0;
  for(const mode of ["original","compact","grounded"] as const){
    await isolatedCoach(mode,async({ask,fixture})=>{
      const {done,sent,error}=await ask([reply()]);
      assert.ok(done,error?.message);
      assert.equal(sent.length,1);
      const {bytes,tools,names}=sent[0];
      console.log(JSON.stringify({mode,bytes,tools,count:names.length,reads:fixture.reads.length,
        operations:done.trace.events.map((e:{operation:string})=>e.operation)}));
      if(mode==="original"){original=bytes;return;}
      assert.ok(bytes<original);
      assert.match(done.answer,/QdJd 70%/);
      assert.match(done.answer,/全范围 35%/);
      assert.match(done.answer,/50% 底池/);
      assert.ok(done.answer.includes(answer));
      assert.equal(fixture.reads.length,mode==="grounded"?2:1);
      assert.equal(fixture.reads.some(r=>r.includeValues),false);
    });
  }
});

test("scoped shortcuts use the real desktop ACK protocol",async()=>{
  await isolatedCoach("compact",async({ask})=>{
    const {done,sent,events,error}=await ask([calls(tool("combo_inspect")),calls(tool("view_show")),reply()],{question:"请展示这手的策略并解释。"});
    assert.ok(done,error?.message);
    assert.equal(sent.length,3);
    assert.ok(events.some(e=>e.type==="presentation-ack"&&e.ack.status==="rendered"));
  });
});

