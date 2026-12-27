import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,statSync,utimesSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {inspectionSource} from "../../runtime/research/inspection-pages.ts";

test("inspection source binds real bytes as well as identity, engine, size and cancel", async t=>{
  const dir=mkdtempSync(join(tmpdir(),"as-inspection-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const doc=join(dir,"study.rls");
  const controller=new AbortController();
  const read=(n=9,engine="a")=>inspectionSource(doc,n,engine,controller.signal);
  const write=(x:string)=>{
    writeFileSync(doc,x);
    utimesSync(doc,1700000000,1700000000);
  };
  write("same bytes");
  const stamp=statSync(doc,{bigint:true});
  const key=await read();
  assert(key);
  assert.equal(await read(),key);
  assert.notEqual(await read(10),key);
  assert.notEqual(await read(9,"b"),key);
  write("fake bytes");
  const next=statSync(doc,{bigint:true});
  assert.equal(stamp.mtimeNs,next.mtimeNs);
  assert.equal(stamp.ino,next.ino);
  assert.equal(stamp.size,next.size);
  assert.notEqual(await read(),key);
  controller.abort();
  await assert.rejects(read(),{name:"AbortError"});
});
