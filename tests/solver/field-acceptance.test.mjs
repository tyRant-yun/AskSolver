import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync, writeFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {requiredFieldChecks, verifyFieldEvidence, verifyPublishedNative, surfaces} from "../../scripts/field-acceptance.mjs";

test("field contracts reject stale, missing, altered and observationally false evidence", async () => {
 const dir=mkdtempSync(join(tmpdir(),"field-gate-test-")), file=join(dir,"evidence.json");
 try {
  const head="a".repeat(40), data="synthetic unit-test artifact, never field acceptance", digest=createHash("sha256").update(data).digest("hex");
  writeFileSync(join(dir,"run.log"),data);
  const fixture=(id,platform,values)=>({id,head,platform,artifacts:[{file:"run.log",sha256:digest}],...values});
  const home="https://tyrant-yun.github.io/AskSolver/";
  const site=fixture("LOC-SITE","windows-webview2",{handoffs:[home,home+"en/"],deniedLaunches:0,trustedClicks:2,routePreserved:true,draftPreserved:true});
  const artifact=(file,bytes)=>{writeFileSync(join(dir,file),bytes);return {file,sha256:createHash("sha256").update(bytes).digest("hex")};};
  site.trace="site.log";
  site.artifacts.push(artifact("site.log",["MESSAGE http://127.0.0.1:3000/solver/real asksolver-official-site:zh-CN","HANDOFF "+home,
    "MESSAGE http://127.0.0.1:3000/solver/real asksolver-official-site:en","HANDOFF "+home+"en/"].join("\n")));
  const persist=fixture("LOC-PERSIST","windows-desktop",{trace:"locale.json"});
  const stages=[{host:"A",before:"en",after:"zh-CN"},{host:"B",before:"zh-CN",after:"en"},{host:"A",before:"en",after:"en"},
   {qaThreadUiCulture:"zh-TW",before:"zh-CN"},{qaThreadUiCulture:"en-US",before:"en"}].map((s,i)=>({...s,origin:"http://127.0.0.1:"+(3000+i)}));
  const trace=stages=>JSON.stringify({stages,disk:{schema:"asksolver.ui-locale/1",locale:"en"},webView2:true});
  persist.artifacts.push(artifact("locale.json",trace(stages)));
  const draft=fixture("DRAFT-EMPTY","browser",{freshInputs:["","","",0,0],allowedAfterThreeFields:false,allowedAfterBothRanges:true,templateExpected:"full-template",templateActual:"full-template",restoreExpected:"old-study",restoreActual:"old-study"});
  const sections=Object.entries(surfaces).map(([section,names])=>fixture("LOC-"+section.toUpperCase(),"browser",{
    beforeFacts:"node+EV+actions",afterFacts:"node+EV+actions",screens:Object.fromEntries(names.map(name=>[name,{locale:"en",rendered:true,visibleTexts:5,accessibleLabels:1,untranslated:[],artifact:"run.log"}]))
  }));
  const required=["scripts/field-acceptance.mjs"];
  const all=[site,persist,draft,...sections];
  const run=(records,sha=head)=>{writeFileSync(file,JSON.stringify({version:1,head:sha,records}));return verifyFieldEvidence(required,head,file)};
  assert.equal(run(all).length,6);
  assert.deepEqual(requiredFieldChecks(["README.md","docs/guide.md"]),[]);
  assert.deepEqual(requiredFieldChecks(["desktop/IndependentCpuDesktop.cs"]),["LOC-SITE","LOC-PERSIST"]);
  assert.throws(()=>verifyFieldEvidence(required,head),/Missing field evidence/);
  assert.throws(()=>run(all,"b".repeat(40)),/HEAD/);
  assert.throws(()=>run(all.slice(1)),/LOC-SITE/);
  for(const [i,edit] of [
    [0,r=>r.handoffs.pop()], [0,r=>r.handoffs.push(home)], [0,r=>r.deniedLaunches++],
    [0,r=>r.platform="browser"], [1,r=>{const v=structuredClone(stages);v[1].before="en";r.trace="wrong-locale.json";r.artifacts.push(artifact(r.trace,trace(v)));}],[1,r=>{const v=structuredClone(stages);v[1].origin=v[0].origin;r.trace="same-port.json";r.artifacts.push(artifact(r.trace,trace(v)));}],
    [2,r=>r.freshInputs[3]=2],[2,r=>r.allowedAfterThreeFields=true],[2,r=>r.restoreActual="reset"],
    [3,r=>r.screens["new-study"].untranslated=["模型"]],[4,r=>delete r.screens.details],[4,r=>r.afterFacts="changed"],
    [5,r=>r.screens.memory.rendered=false],[5,r=>r.artifacts[0].sha256="0".repeat(64)],
  ]){
    const altered=structuredClone(all);edit(altered[i]);assert.throws(()=>run(altered),/LOC-|DRAFT-/);
  }
  // The WebView callback is deliberately insufficient at stable publication.
  run(all);
  await assert.rejects(verifyPublishedNative(required,head,file,join(dir,"run.log")), /Win64 release evidence/);
  const key=home+"en/";
  const published=(urls,transport="standard-exe")=>{
    const proof=artifact("package.json",JSON.stringify({head,exeSha256:digest,clickSource:transport,
      systemBrowserUrls:urls,session:"standard-exe",restartPreferencePreserved:true,
      fromOrigin:"http://127.0.0.1:5001",toOrigin:"http://127.0.0.1:5002"}));
    writeFileSync(file,JSON.stringify({version:1,head,records:all,release:{head,exeSha256:digest,trace:proof}}));
    return verifyPublishedNative(required,head,file,join(dir,"run.log"));
  };
  await assert.rejects(published([home,key],"intercepted-webview"),/real OS browser/);
  await assert.rejects(published([home]),/real OS browser/);
  assert.equal((await published([home,key])).length,6);
 } finally {rmSync(dir,{recursive:true,force:true})}
});
