import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateLifecycleRun,verifyLifecycleEvidence,expectedCase,scriptHashes,publicFacts} from './release-lifecycle-evidence.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const h=hash('fixture'), h2=hash('other');
const f={head:'1'.repeat(40),base:'2'.repeat(40),tag:'v0.3.7',previousTag:'v0.3.6',serial:15,baseSerial:14,zipSha256:h,baseZipSha256:h2,standardSha256:h2,oldStandardSha256:h,oldOfflineSha256:h2,ticketSha256:h2,baseTicketSha256:h,historySha256:h,deltaSha256:h2,deltaTicketSha256:h,wire:'fixture signed wire',files:{'dist/build.json':h,'node.exe':h2}};
const nonce='11111111-1111-1111-1111-111111111111';
const png=byte=>{const b=Buffer.alloc(1024,byte);Buffer.from([137,80,78,71,13,10,26,10]).copy(b);b.writeUInt32BE(1280,16);b.writeUInt32BE(800,20);return b;};
const nativePhases=['practice','restart-1','restart-2'];
const nativeImages=Object.fromEntries(nativePhases.map((phase,i)=>['native-'+phase+'.png',png(i+3)]));
const native=phase=>{
 const pid=4100+nativePhases.indexOf(phase),image='native-'+phase+'.png';
 const trace=['desktop-start','desktop-pid:'+pid,'local-child-started','pinned-runtime-ready; preparing WebView2','webview-runtime-present','webview-initialized','navigating','offline-page-loaded','editor-ready'].map((step,i)=>((i+1)*70)+'\t'+step);
 return {pid,foregroundPid:pid,elapsedMs:3000,trace,image,sha256:hash(nativeImages[image]),width:1280,height:800};
};
const log=mode=>[...nativePhases.map(phase=>'native editor-ready screenshot '+native(phase).image+' pid='+native(phase).pid),'production '+mode+' UpdateStage.Apply authenticated and staged','Click on rendered Practice action: Fold','Deferred server readback confirms this same hand settled.','real product Practice creation, human fold and settlement','cold restart 1 complete','cold restart 2 complete'].join('\n');
function fixture(mode){
 const study={id:'study-abc',version:1,board:'9c 6s 2d',solutionId:'real-solution-old'};
 const build=(commit,version)=>({commit,version,dirty:false});
 const state={Highest:f.serial,Active:f.wire,Pending:null,Recovered:false,Rollback:false};
 const inventory={files:{...f.files},extras:[]};
 const inputs={'candidate-standard.exe':f.standardSha256,'candidate.zip':f.zipSha256,'candidate.ticket':f.ticketSha256,'sealed-test-launcher.exe':f.oldStandardSha256};
 if(mode==='delta')Object.assign(inputs,{'candidate.delta':f.deltaSha256,'candidate.delta.ticket':f.deltaTicketSha256});
 return JSON.parse(JSON.stringify({schema:1,case:expectedCase(f,nonce),guest:'WDAGUtilityAccount',transport:mode,old:{...study,build:build(f.base,'0.3.6'),exeSha256:f.oldOfflineSha256,exitCode:0},inputHashes:inputs,pending:{Highest:f.serial,Pending:f.wire},phases:['practice','restart-1','restart-2'].map(phase=>({phase,native:native(phase),build:build(f.head,'0.3.7'),study,exitCode:0,exeSha256:f.oldStandardSha256,state:{open:state,closed:state},inventory:{open:inventory,closed:inventory},...(phase==='practice'?{practice:{beforeId:'hand-1',afterId:'hand-1',beforeComplete:false,afterComplete:true}}:{})}))}));
}
const validate=(r,trace=log('delta'),status='PASS',after=png(2),images=nativeImages)=>validateLifecycleRun(f,'delta',r,nonce,trace,png(1),after,status,images);
test('signed after-use gate requires full candidate identity, rendered Practice, old study and two immutable cold restarts',()=>{
 assert.doesNotThrow(()=>validate(fixture('delta')));
 const attacks=[
  r=>delete r.case.targetTag, r=>r.case.targetCommit=f.base, r=>r.case.standardSha256=h,
  r=>r.case.baseZipSha256=h, r=>r.inputHashes['candidate.zip']=h2, r=>r.inputHashes['candidate-standard.exe']=h,
  r=>r.old.build.version='0.3.5', r=>r.old.exeSha256=h, r=>r.pending.Pending='different ticket',
  r=>r.phases.pop(), r=>r.phases[2].build.commit=f.base, r=>r.phases[2].state.open.Recovered=true,
  r=>r.phases[1].state.closed.Rollback=true, r=>r.phases[2].exitCode=1, r=>r.phases[2].study.id='study-other',
  r=>r.phases[1].inventory.closed.files['dist/build.json']=h2, r=>delete r.phases[2].inventory.open.files['node.exe'],
  r=>r.phases[0].inventory.closed.extras.push('extra.pyc'), r=>r.phases[0].practice.afterId='hand-2',
  r=>r.phases[0].practice.afterComplete=false,
  r=>delete r.phases[0].native,
  r=>r.phases[0].native.trace=r.phases[0].native.trace.filter(x=>!x.endsWith('editor-ready')),
  r=>r.phases[0].native.pid=1234, r=>r.phases[1].native.foregroundPid=9999,
  r=>r.phases[2].native.trace=r.phases[0].native.trace,
  r=>r.phases[2].native.elapsedMs=10, r=>r.phases[1].native.sha256=h,
  r=>delete r.case.nativeReadyProtocol,
 ];
 for(const mutate of attacks){const row=fixture('delta');mutate(row);assert.throws(()=>validate(row),/Lifecycle evidence/);}
 assert.throws(()=>validate(fixture('delta'),'PASS'),/trace|evidence event/);
 assert.throws(()=>validate(fixture('delta'),log('delta'),'PASS',png(2),{}),/native workbench screenshot/);
 assert.throws(()=>validate(fixture('delta'),log('delta'),'PASS',png(2),{...nativeImages,'native-practice.png':png(99)}),/native workbench screenshot/);
 assert.throws(()=>validate(fixture('delta'),log('delta'),'FAIL'),/PASS/);
 assert.throws(()=>validate(fixture('delta'),log('delta'),'PASS',png(1)),/identical/);
 assert.throws(()=>validate({schema:1,guest:'WDAGUtilityAccount',transport:'delta'}),/candidate/);
});
test('publication refuses missing, tampered, stale and incomplete after-use receipts even if asset signature gate succeeds',()=>{
 const root=mkdtempSync(join(tmpdir(),'asksolver-release-lifecycle-'));
 try{
 const path=join(root,'lifecycle-receipt.json');
 assert.throws(()=>verifyLifecycleEvidence(f,root));
 const runs=['full','delta'].map(mode=>{
  const folder=join(root,mode,'results');mkdirSync(folder,{recursive:true});
  const artifacts={...nativeImages,'status.txt':'PASS','observations.json':JSON.stringify(fixture(mode)),'accept.log':log(mode),'practice-before-action.png':png(1),'practice-after-action.png':png(2)};
  for(const [n,b] of Object.entries(artifacts))writeFileSync(join(folder,n),b);
  const files={...fixture(mode).inputHashes, 'AskSolver-0.3.6-win-x64-offline.exe':f.oldOfflineSha256,'guest.ps1':scriptHashes()['test-sealed-practice-guest.ps1'],'test-sealed-practice-click.mjs':scriptHashes()['test-sealed-practice-click.mjs'],'stage.exe':h,'lifecycle.json':h};
  for(const n of ['UpdateStore.cs','UpdateDelta.cs','test-sealed-practice-stage.cs'])files[n]=scriptHashes()[n];
  const manifest=JSON.stringify(Object.entries(files).map(([file,sha256])=>({file,bytes:1,sha256})));writeFileSync(join(root,mode,'host-files.json'),manifest);
  return {mode,hostManifestSha256:hash(manifest),artifacts:Object.fromEntries(Object.entries(artifacts).map(([n,b])=>[n,hash(b)]))};
 });
 const receipt={schema:1,nonce,assets:publicFacts(f),scripts:scriptHashes(),runs};
 const set=r=>writeFileSync(path,JSON.stringify(r));set(receipt);
 assert.deepEqual(verifyLifecycleEvidence(f,root).afterUse,['full','delta']);
 assert.throws(()=>verifyLifecycleEvidence({...f,tag:'v0.3.8'},root),/binding/);
 set({...receipt,runs:[runs[0]]});assert.throws(()=>verifyLifecycleEvidence(f,root),/missing or ambiguous/);set(receipt);
 const obs=join(root,'delta','results','observations.json'),orig=readFileSync(obs,'utf8');writeFileSync(obs,orig+' ');assert.throws(()=>verifyLifecycleEvidence(f,root),/changed/);
 // Even resealing an observed artifact cannot turn a semantic failure into PASS.
 const bad=fixture('delta');bad.phases[2].state.closed.Recovered=true;const body=JSON.stringify(bad);writeFileSync(obs,body);
 const rewrite=structuredClone(receipt);rewrite.runs[1].artifacts['observations.json']=hash(body);set(rewrite);assert.throws(()=>verifyLifecycleEvidence(f,root),/fallback/);
 const cli=join(dirname(fileURLToPath(import.meta.url)),'verify-product-publication.mjs');
 assert.throws(()=>execFileSync(process.execPath,[cli,'public.pem','15','assets','v0.3.7','old','v0.3.6','history','field.json','standard.exe'],{stdio:'pipe'}),/LIFECYCLE_DIR/);
 }finally{rmSync(root,{recursive:true,force:true});}
});

test('reduced transport still requires the exact same native evidence and cannot be selected by a receipt',()=>{
 const root=mkdtempSync(join(tmpdir(),'asksolver-ui-lifecycle-'));
 try{
  const candidate={...f,releaseTier:{tier:'UI_PATCH',reason:'reviewed style bytes unchanged'}};
  const mode='delta',folder=join(root,mode,'results');mkdirSync(folder,{recursive:true});
  const row=fixture(mode);row.case=expectedCase(candidate,nonce);
  const artifacts={...nativeImages,'status.txt':'PASS','observations.json':JSON.stringify(row),'accept.log':log(mode),'practice-before-action.png':png(1),'practice-after-action.png':png(2)};
  for(const [n,b] of Object.entries(artifacts))writeFileSync(join(folder,n),b);
  const files={...row.inputHashes,'AskSolver-0.3.6-win-x64-offline.exe':f.oldOfflineSha256,'guest.ps1':scriptHashes()['test-sealed-practice-guest.ps1'],'test-sealed-practice-click.mjs':scriptHashes()['test-sealed-practice-click.mjs'],'stage.exe':h,'lifecycle.json':h};
  for(const n of ['UpdateStore.cs','UpdateDelta.cs','test-sealed-practice-stage.cs'])files[n]=scriptHashes()[n];
  const manifest=JSON.stringify(Object.entries(files).map(([file,sha256])=>({file,bytes:1,sha256})));writeFileSync(join(root,mode,'host-files.json'),manifest);
  const run={mode,hostManifestSha256:hash(manifest),artifacts:Object.fromEntries(Object.entries(artifacts).map(([n,b])=>[n,hash(b)]))};
  const receipt={schema:1,nonce,assets:publicFacts(candidate),scripts:scriptHashes(),runs:[run]};
  const path=join(root,'lifecycle-receipt.json');writeFileSync(path,JSON.stringify(receipt));
  const result=verifyLifecycleEvidence(candidate,root);assert.deepEqual(result.afterUse,['delta']);assert.deepEqual(result.notRequired,['full']);
  assert.throws(()=>verifyLifecycleEvidence({...candidate,releaseTier:{tier:'FULL',reason:'protected byte drift'}},root),/binding/);
  assert.throws(()=>verifyLifecycleEvidence(f,root),/binding/);
  const changed=structuredClone(row);changed.phases[2].inventory.closed.extras.push('extra.pyc');
  const body=JSON.stringify(changed);writeFileSync(join(folder,'observations.json'),body);
  const r=structuredClone(receipt);r.runs[0].artifacts['observations.json']=hash(body);writeFileSync(path,JSON.stringify(r));
  assert.throws(()=>verifyLifecycleEvidence(candidate,root),/unknown installed file/);
 }finally{rmSync(root,{recursive:true,force:true});}
});
