import assert from "node:assert/strict";
import {test} from "node:test";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {once} from "node:events";
import {performance} from "node:perf_hooks";
import {startRuntime} from "../../runtime/server.ts";
import type {ArchivedStudyView,OfflineTurnMenu} from "../../contracts/solver/offline-turn-source.ts";
import {StudyReader} from "../../runtime/engines/offline-study-reader.ts";
import {studyChanceMenu,studyChance,legacyChanceMenu} from "../../contracts/solver/offline-study.ts";

const root=process.env.CHANCE_QA_PROFILES;
const core=process.env.CHANCE_QA_CORE;
const python=process.env.CHANCE_QA_PYTHON;
const oldCore=process.env.CHANCE_QA_OLD_CORE;
type View = ArchivedStudyView & {menu:OfflineTurnMenu[]};
type ChanceReport = {cards:{card:string,probability:number|null,ev:(number|null)[],eq:(number|null)[]}[]};
const enabled=!!(root&&core&&python&&oldCore);
test("real offline-turn API deal indices and explicit report agree on every card across archive profiles",{
  skip:!enabled
},async(t)=>{
  const directory=mkdtempSync(join(tmpdir(),"asksolver-chance-api-"));
  const runtime=startRuntime({directory,workspaceId:"chance-menu-fixture",port:0});
  t.after(async()=>{await runtime.close();rmSync(directory,{recursive:true,force:true});});
  await once(runtime.server,"listening");
  const address=runtime.server.address();
  assert.ok(address&&typeof address==="object");
  const host={python:python!,evaluationRoot:core!,compact:true as const};
  const oldHost={...host,evaluationRoot:oldCore!};
  const wire:{reader:StudyReader,op:string}[]=[];
  const original=StudyReader.prototype.request;
  t.mock.method(StudyReader.prototype,"request",function(this:StudyReader,...args:Parameters<StudyReader["request"]>){
    wire.push({reader:this,op:args[1].op});
    return original.apply(this,args);
  });
  for(const mode of ["full","standard","compact","policy"]){
    const file=join(root!,"new",mode+".rls");
    const receipt=JSON.parse(readFileSync(join(root!,"new",mode+".json"),"utf8"));
    const entry={archive:file,manifestSha256:receipt.manifestSha256,label:mode};
    const oldReader = new StudyReader(oldHost,entry,30_000,mode==="policy"?"lazy-strategy":"study");
    await oldReader.start();
    t.after(()=>oldReader.close());
    const key=await runtime.service.real.offlineStudies.trial({archive:file,digest:receipt.manifestSha256,label:mode,
      ...(mode==="policy"?{analysisProfile:"fixed-policy-lazy/1" as const}:{})},
      {...host,policyHost:host});
    const get=async<T=View>(path:string,extra=""):Promise<{result:T,ms:number}>=>{
      const start=performance.now();
      const q=new URLSearchParams({profile:"solutions",board:key,path});
      if(extra)q.set("report",extra);
      const r:Response=await fetch(`http://127.0.0.1:${address.port}/api/analysis/offline-turn?${q}`);
      const result=await r.json() as T;
      assert.equal(r.status,200,JSON.stringify(result).slice(0,1000));return {result,ms:performance.now()-start};
    };
    wire.length=0;
    const a=await get("0.0");
    assert.equal(a.result.kind,"chance");
    const turnCard="2c",turnIndex=a.result.menu.findIndex(c=>c.card===turnCard);
    assert.ok(turnIndex>=0); assert.equal(a.result.menu.length,49);
    const oldTurn=await oldReader.request(studyChance,{op:"chance",path:[0,0]});
    const oldFallback=await oldReader.chanceMenu([0,0]); // negotiated fallback on old native Core
    assert.deepEqual(oldFallback,legacyChanceMenu(oldTurn));
    const byIndex=await get(`0.0.${turnIndex}`);
    assert.equal(byIndex.result.publicBoard.at(-1),turnCard);
    const p=`0.0.${turnIndex}.0.0`;
    const b=await get(p);
    assert.equal(b.result.kind,"chance");assert.equal(b.result.menu.length,48);
    const oldRiver=await oldReader.request(studyChance,{op:"chance",path:[0,0,turnCard,0,0]});
    for(const [menu,report] of [[a.result.menu,oldTurn.cards],[b.result.menu,oldRiver.cards]] as const)
      for(let i=0;i<report.length;i++){
        assert.equal(menu[i].card,report[i].card);
        if(report[i].probability===null)assert.equal(menu[i].frequency,null);
        else assert.ok(typeof menu[i].frequency==="number"&&Math.abs(menu[i].frequency!-report[i].probability!)<1e-12);
      }
    const riverCard="2h",riverIndex=b.result.menu.findIndex(c=>c.card===riverCard);
    assert.ok(riverIndex>=0);
    const selected=await get(`${p}.${riverIndex}`);
    assert.equal(selected.result.publicBoard.at(-1),riverCard);
    assert.deepEqual(selected.result.study.path,[0,0,turnCard,0,0,riverCard]);
    assert.equal(await runtime.service.real.offlineStudies.researchIndices(receipt.manifestSha256,selected.result.study.path),`${p}.${riverIndex}`);
    const navigation=wire.filter(r=>r.reader!==oldReader);
    assert.ok(navigation.some(r=>r.op==="chance-menu"));
    assert.ok(navigation.every(r=>r.op!=="chance"));
    if(mode!=="policy"){
      wire.length=0;
      const full=await get<ChanceReport>(p,"chance");
      assert.ok(full.result.cards.every(c=>"ev" in c&&"eq" in c));
      assert.equal(full.result.cards.length,48);
      assert.ok(full.result.cards.some(c=>c.ev.some(x=>typeof x==="number")));
      assert.ok(wire.some(r=>r.op==="chance"));
    }
    const warm=await get(p);
    console.log(JSON.stringify({mode,turnMs:a.ms,riverMenuMs:b.ms,selectedMs:selected.ms,warmMenuMs:warm.ms}));
    await oldReader.close();
  }
});
test("chance-menu schema rejects out-of-order, missing, duplicate, null-known and nonconserving cards",()=>{
  const board=["Jh","9d","2d"], cards=[..."23456789TJQKA"].flatMap(r=>[..."cdhs"].map(s=>r+s)).filter(c=>!board.includes(c)).map(card=>({card,probability:1/49}));
  const ok={schema:"chance-menu/1",gameId:"a".repeat(64),path:[0,0],board,absoluteReach:.1,probabilityStatus:"known",cards};
  assert.ok(studyChanceMenu.safeParse(ok).success);
  // A representable conditional distribution can coexist with an absolute
  // reach rounded to zero (subnormal parent mass); this is not unreachable.
  const underflow = studyChanceMenu.parse({...ok,absoluteReach:0});
  assert.equal(underflow.probabilityStatus,"known");
  assert.deepEqual(underflow.cards,cards);
  for(const bad of [cards.slice(1),[...cards].reverse(),[cards[0],...cards.slice(0,-1)],[{card:cards[0].card,probability:null},...cards.slice(1)],[{card:cards[0].card,probability:0},...cards.slice(1)]])
    assert.equal(studyChanceMenu.safeParse({...ok,cards:bad}).success,false);
  assert.ok(studyChanceMenu.safeParse({...ok,absoluteReach:0,probabilityStatus:"unreachable",cards:cards.map(c=>({...c,probability:null}))}).success);
});
