// Release acceptance; signing is a prerequisite, never evidence of successful use.
import {createHash,createPublicKey,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,existsSync,mkdirSync,copyFileSync,lstatSync,renameSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {releaseBaseline} from './release-baseline-policy.mjs';
import {sourceInputs,classifyArtifacts,requiredTransportModes,transportScope} from './release-impact-tier.mjs';
const here=dirname(fileURLToPath(import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');
const digest=f=>sha(readFileSync(f));
const read=f=>readFileSync(f,'utf8').replace(/^\uFEFF/,'');
const json=f=>JSON.parse(read(f));
const check=(v,m)=>{if(!v)throw Error('Lifecycle evidence: '+m);};
const hex=/^[0-9a-f]{64}$/, commit=/^[0-9a-f]{40}$/;
const equal=(a,b)=>a!==null&&b!==null&&typeof a==='object'&&typeof b==='object'&&Object.keys(a).length===Object.keys(b).length&&Object.entries(b).every(([k,v])=>a[k]===v);
const zip='AskSolver-policy-win-x64.zip', ticket='AskSolver-policy-win-x64.ticket', patch='AskSolver-policy-win-x64.delta';
const exeName=tag=>'AskSolver-'+tag.slice(1)+'-win-x64.exe';
const offlineName=tag=>'AskSolver-'+tag.slice(1)+'-win-x64-offline.exe';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const nativePhases=['practice','restart-1','restart-2'];
const nativeName=phase=>'native-'+phase+'.png';
const nativeFiles=nativePhases.map(nativeName);
const proofFiles=[...nativeFiles,'status.txt','observations.json','accept.log','practice-before-action.png','practice-after-action.png'];
const scripts=['test-sealed-practice-guest.ps1','test-sealed-practice-click.mjs','test-sealed-practice-stage.cs','test-sealed-practice.ps1','inspect-release-lifecycle.ps1','release-lifecycle-evidence.mjs','UpdateStore.cs','UpdateDelta.cs','release-impact-tier.mjs'];
export const scriptHashes=()=>Object.fromEntries(scripts.map(f=>[f,digest(join(here,f))]));
const modes=requiredTransportModes;
function officialBaseAsset(prior,name,path){
 const rows=prior.assets.filter(a=>a.name===name&&a.state==='uploaded');
 check(rows.length===1&&rows[0].digest==='sha256:'+digest(path),'old artifact '+name+' is not the exact published asset');
}
export async function releaseFacts({key,serial,assets,tag,previousDir,previousTag,history,exe}){
 const basis=await releaseBaseline(tag,previousDir,previousTag,history);
 check(!basis.exception&&basis.previousStableTag===previousTag,'this channel requires an actual previous published release; no after-use waiver');
 const head=git('rev-parse','HEAD'),base=git('rev-parse','--verify',previousTag+'^{commit}');
 check(!git('status','--porcelain')&&commit.test(head)&&commit.test(base)&&head!==base,'clean reviewed candidate and prior commit required');
 check(tag==='v'+json(resolve('package.json')).version,'candidate tag/version mismatch');
 // Signature, adjacency, exact full and reconstructed delta bytes are independently verified.
 execFileSync(process.execPath,[join(here,'update-release.mjs'),'verify',key,serial,assets,tag,previousDir,previousTag,history],{stdio:'inherit'});
 const previous=json(history).flat().find(r=>r.tag_name===previousTag&&r.draft===false&&r.prerelease===false);
 const oldExe=join(previousDir,exeName(previousTag)),oldOffline=join(previousDir,offlineName(previousTag));
 for(const f of [zip,ticket,exeName(previousTag),offlineName(previousTag)])officialBaseAsset(previous,f,join(previousDir,f));
 const wire=read(join(assets,ticket)),oldWire=read(join(previousDir,ticket)),target=wire.split('\n'),prior=oldWire.split('\n');
 // Inspect actual EXE embedded ZIP and ReleasePin constants, independently from the receipt.
 const {source,paths}=sourceInputs(base,head,previousTag,tag);
 check(source.tier!=='NO_BINARY','documentation-only scope should not produce a new binary release');
 const inspect=JSON.parse(execFileSync('powershell.exe',['-NoProfile','-File',join(here,'inspect-release-lifecycle.ps1'),'-Zip',resolve(assets,zip),'-StandardExe',resolve(exe),'-OldExe',resolve(oldExe),'-OldOfflineExe',resolve(oldOffline),...(source.tier==='UI_CANDIDATE'?['-OldZip',resolve(previousDir,zip)]:[])],{encoding:'utf8',maxBuffer:4*1024*1024}).replace(/^\uFEFF/,''));
 const {n,e}=createPublicKey(read(key)).export({format:'jwk'}),b64=x=>Buffer.from(x,'base64url').toString('base64');
 const xml='<RSAKeyValue><Modulus>'+b64(n)+'</Modulus><Exponent>'+b64(e)+'</Exponent></RSAKeyValue>';
 check(inspect.standard.embeddedSha256===target[4]&&inspect.standard.serial===Number(serial)&&inspect.standard.key===xml,'candidate standard EXE does not embed exact signed ZIP/pin');
 check(inspect.oldStandard.embeddedSha256===prior[4]&&inspect.oldStandard.serial===Number(prior[1])&&inspect.oldStandard.key===xml&&inspect.oldOffline.serial===Number(prior[1])&&inspect.oldOffline.key===xml,'official previous launcher or pin mismatch');
 check(inspect.build.productCommit===head&&inspect.build.productVersion===tag.slice(1)&&inspect.build.dirty===false,'packaged build identity differs from reviewed HEAD');
 const releaseTier=classifyArtifacts({source,paths,oldFiles:inspect.old?.files,files:inspect.files,oldBuild:inspect.old?.build,build:inspect.build,oldText:inspect.old?.text,text:inspect.text,base,head,baseTree:git('rev-parse',base+':src'),headTree:git('rev-parse',head+':src'),previousTag,tag});
 const delta=existsSync(join(assets,patch));
 return {head,base,tag,previousTag,releaseTier,serial:Number(serial),baseSerial:Number(prior[1]),zipSha256:target[4],baseZipSha256:prior[4],standardSha256:inspect.standard.sha256,oldStandardSha256:inspect.oldStandard.sha256,oldOfflineSha256:inspect.oldOffline.sha256,ticketSha256:digest(join(assets,ticket)),baseTicketSha256:digest(join(previousDir,ticket)),historySha256:basis.historySha256,deltaSha256:delta?digest(join(assets,patch)):null,deltaTicketSha256:delta?digest(join(assets,patch+'.ticket')):null,wire,files:inspect.files};
}
export const publicFacts=({wire,files,releaseTier,...f})=>releaseTier?{...f,releaseTierName:releaseTier.tier,releaseTierSha256:sha(JSON.stringify(releaseTier))}:f;
export function expectedCase(f,nonce){return {...publicFacts(f),formal:true,nativeReadyProtocol:"cover-retired/1",nonce,baseCommit:f.base,targetCommit:f.head,baseTag:f.previousTag,targetTag:f.tag,targetSerial:f.serial,baseOfflineExe:offlineName(f.previousTag)};}
function png(b){return b.length>1000&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&b.readUInt32BE(16)===1280&&b.readUInt32BE(20)===800;}
function validateNativeStartup(phase,record,image,log){
 const name=nativeName(phase);
 check(record && Number.isInteger(record.pid) && record.pid>0 && record.foregroundPid===record.pid && record.image===name &&
  Number.isInteger(record.elapsedMs) && record.elapsedMs>0 && record.elapsedMs<=250000,
  'missing foreground native editor '+phase);
 const trace=record.trace;
 check(Array.isArray(trace)&&trace.every(x=>typeof x==='string'&&/^\d+\t[^\r\n]+$/.test(x)), 'missing native phase trace '+phase);
 const steps=trace.map(x=>{const [ms,step]=x.split('\t');return {ms:Number(ms),step};});
 check(steps.every((x,i)=>Number.isSafeInteger(x.ms)&&x.ms>=0&&(!i||x.ms>=steps[i-1].ms)&&x.ms<=record.elapsedMs),
  'native readiness trace timing differs from this launch '+phase);
 const find=name=>steps.map(x=>x.step).flatMap((x,i)=>x===name?[i]:[]);
 const first=['desktop-start','desktop-pid:'+record.pid,'local-child-started','pinned-runtime-ready; preparing WebView2','webview-runtime-present','webview-initialized','navigating'].map(find);
 check(first.every((v,i)=>v.length===1&&(!i||v[0]>first[i-1][0]))&&
   steps.filter(x=>x.step.startsWith('desktop-pid:')).length===1&& !steps.some(x=>x.step==='startup-failed'||x.step==='offline-page-failed'),
  'stale native process or incomplete startup milestones '+phase);
 for(const name of ['offline-page-loaded','editor-ready']){
  const at=find(name);check(at.length===1&&at[0]>first.at(-1)[0], 'missing native '+name+' '+phase);
 }
 check(Buffer.isBuffer(image)&&image.length>1000&&image.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&
   Number.isInteger(record.width)&&record.width>=600&&record.width<=4096&&Number.isInteger(record.height)&&record.height>=400&&record.height<=4096&&
   image.readUInt32BE(16)===record.width&&image.readUInt32BE(20)===record.height&&sha(image)===record.sha256,
   'native workbench screenshot missing or inconsistent '+phase);
 check(log.includes('native editor-ready screenshot '+name+' pid='+record.pid),'native editor evidence event missing '+phase);
}
export function validateLifecycleRun(f,mode,observations,nonce,log,before,after,status,nativeImages={}){
 const r=observations,c=r?.case;
 check(status.trim()==='PASS'&&r?.schema===1&&r.guest==='WDAGUtilityAccount'&&r.transport===mode,'missing isolated native PASS observation');
 check(equal(c,expectedCase(f,nonce)),'receipt belongs to another candidate, old baseline or test run');
 const inputs={'candidate-standard.exe':f.standardSha256,'candidate.zip':f.zipSha256,'candidate.ticket':f.ticketSha256,'sealed-test-launcher.exe':f.oldStandardSha256};
 if(mode==='delta'){inputs['candidate.delta']=f.deltaSha256;inputs['candidate.delta.ticket']=f.deltaTicketSha256;}
 check(equal(r.inputHashes,inputs),'guest did not observe the exact candidate bytes');
 const build=(b,head,tag)=>equal(b,{commit:head,version:tag.slice(1),dirty:false});
 const old=r.old, study={id:old?.id,version:1,board:'9c 6s 2d',solutionId:old?.solutionId};
 check(old&&build(old.build,f.base,f.previousTag)&&old.exitCode===0&&old.exeSha256===f.oldOfflineSha256&&/^study-[\w-]+$/.test(old.id)&&/^real-solution-[\w-]+$/.test(old.solutionId)&&old.version===1&&old.board===study.board,'prior user study and old solved reference not established');
 check(r.pending?.Highest===f.serial&&r.pending.Pending===f.wire,'actual signed pending update was not observed');
 check(Array.isArray(r.phases)&&r.phases.map(p=>p.phase).join(',')===nativePhases.join(','),'practice and two ordered cold restarts required');
 check(Object.keys(f.files).length>0&&Object.values(f.files).every(x=>hex.test(x)),'target per-entry manifest absent');
 for(const p of r.phases){
   validateNativeStartup(p.phase,p.native,nativeImages[nativeName(p.phase)],log);
   check(build(p.build,f.head,f.tag)&&p.exeSha256===f.oldStandardSha256&&p.exitCode===0&&equal(p.study,study),'wrong native launcher/version, abnormal exit or lost user data in '+p.phase);
   for(const point of ['open','closed']){
     const st=p.state?.[point],inv=p.inventory?.[point];
     check(st?.Highest===f.serial&&st.Active===f.wire&&st.Pending===null&&!st.Recovered&&!st.Rollback,'fallback/recovery or inactive ticket in '+p.phase+'/'+point);
     check(Array.isArray(inv?.extras)&&inv.extras.length===0&&equal(inv.files,f.files),'missing, changed or unknown installed file in '+p.phase+'/'+point);
   }
 }
 const p=r.phases[0].practice;
 check(typeof p?.beforeId==='string'&&p.beforeId&&p.beforeId===p.afterId&&p.beforeComplete===false&&p.afterComplete===true,'Practice settlement was not read back for the same hand');
 check(log.includes('production '+mode+' UpdateStage.Apply authenticated and staged')&&log.includes('Click on rendered Practice action:')&&log.includes('Deferred server readback confirms this same hand settled.')&&log.indexOf('cold restart 1 complete')>log.indexOf('real product Practice creation, human fold and settlement')&&log.indexOf('cold restart 2 complete')>log.indexOf('cold restart 1 complete')&&!/\bFAIL\b/.test(log),'execution trace does not show ordered native after-use checks');
 check(png(before)&&png(after)&&sha(before)!==sha(after),'rendered before/after evidence missing or identical');
}
export function verifyLifecycleEvidence(f,root,receiptName='lifecycle-receipt.json'){
 const receipt=json(join(root,receiptName));
 check(receipt.schema===1&&typeof receipt.nonce==='string'&&/^[0-9a-f-]{36}$/.test(receipt.nonce)&&equal(receipt.assets,publicFacts(f))&&equal(receipt.scripts,scriptHashes()),'receipt build/assets/acceptance script binding differs');
 check(Array.isArray(receipt.runs)&&receipt.runs.map(r=>r.mode).join(',')===modes(f).join(','),'missing or ambiguous required full/delta lifecycle');
 for(const run of receipt.runs){
  const folder=join(root,run.mode,'results');
  const manifest=join(root,run.mode,'host-files.json');
  check(run.hostManifestSha256===digest(manifest),'host input manifest changed');
  const rows=json(manifest);check(Array.isArray(rows)&&rows.every(r=>typeof r.file==='string'&&r.bytes>0&&hex.test(r.sha256))&&new Set(rows.map(r=>r.file)).size===rows.length,'ambiguous host input manifest');
  const observed=Object.fromEntries(rows.map(r=>[r.file,r.sha256]));
  const requiredInputs={'candidate-standard.exe':f.standardSha256,'candidate.zip':f.zipSha256,'candidate.ticket':f.ticketSha256,'sealed-test-launcher.exe':f.oldStandardSha256,[offlineName(f.previousTag)]:f.oldOfflineSha256,'guest.ps1':receipt.scripts['test-sealed-practice-guest.ps1'],'test-sealed-practice-click.mjs':receipt.scripts['test-sealed-practice-click.mjs']};
  for(const n of ['UpdateStore.cs','UpdateDelta.cs','test-sealed-practice-stage.cs'])requiredInputs[n]=receipt.scripts[n];
  if(run.mode==='delta')Object.assign(requiredInputs,{'candidate.delta':f.deltaSha256,'candidate.delta.ticket':f.deltaTicketSha256});
  check(Object.entries(requiredInputs).every(([n,h])=>observed[n]===h)&&hex.test(observed['stage.exe'])&&hex.test(observed['lifecycle.json']),'actual test harness or read-only asset mount differs');
  check(equal(run.artifacts,Object.fromEntries(proofFiles.map(n=>{const p=join(folder,n);check(lstatSync(p).isFile()&&lstatSync(p).size>0&&lstatSync(p).size<=8*1024*1024,'invalid artifact '+n);return [n,digest(p)];}))),'changed/missing replay artifact');
  validateLifecycleRun(f,run.mode,json(join(folder,'observations.json')),receipt.nonce,read(join(folder,'accept.log')),readFileSync(join(folder,'practice-before-action.png')),readFileSync(join(folder,'practice-after-action.png')),read(join(folder,'status.txt')),Object.fromEntries(nativeFiles.map(n=>[n,readFileSync(join(folder,n))])));
 }
 return {...transportScope(f),receiptSha256:digest(join(root,receiptName))};
}
function prepare(f,root,opts){
 mkdirSync(root);const nonce=randomUUID();writeFileSync(join(root,'run.json'),JSON.stringify({nonce,assets:publicFacts(f),releaseTier:f.releaseTier}),{flag:'wx'});
 for(const mode of modes(f)){
  const fixture=join(root,'fixture-'+mode);mkdirSync(fixture);
  const put=(src,name)=>copyFileSync(src,join(fixture,name));
  writeFileSync(join(fixture,'lifecycle.json'),JSON.stringify(expectedCase(f,nonce)));
  put(join(opts.previousDir,exeName(f.previousTag)),'sealed-test-launcher.exe');put(opts.exe,'candidate-standard.exe');
  put(join(opts.assets,zip),'candidate.zip');put(join(opts.assets,ticket),'candidate.ticket');
  if(mode==='delta'){put(join(opts.assets,patch),'candidate.delta');put(join(opts.assets,patch+'.ticket'),'candidate.delta.ticket');}
  execFileSync(process.execPath,[join(here,'update-release.mjs'),'anchor',opts.key,String(f.baseSerial),join(fixture,'old-pin.cs')]);
  writeFileSync(join(fixture,'embedded-pin.cs'),'internal static class DesktopPayloadPin { public const string Sha256="'+f.baseZipSha256+'"; }');
 }
 return {modes:modes(f),releaseTier:f.releaseTier,notRequired:transportScope(f).notRequired};
}
function seal(f,root){
 const initial=json(join(root,'run.json'));check(equal(initial.assets,publicFacts(f)),'prepared candidate differs');
 const runs=modes(f).map(mode=>({mode,hostManifestSha256:digest(join(root,mode,'host-files.json')),artifacts:Object.fromEntries(proofFiles.map(n=>[n,digest(join(root,mode,'results',n))]))}));
 const path=join(root,'lifecycle-receipt.json'), pending=join(root,'lifecycle-receipt.pending.json');check(!existsSync(path),'receipt already sealed');writeFileSync(pending,JSON.stringify({schema:1,nonce:initial.nonce,assets:publicFacts(f),scripts:scriptHashes(),runs}),{flag:'wx'});
 const proof=verifyLifecycleEvidence(f,root,'lifecycle-receipt.pending.json');renameSync(pending,path);return proof;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [op,key,serial,assets,tag,previousDir,previousTag,history,exe,root,...extra]=process.argv.slice(2);
 check(['prepare','seal','verify'].includes(op)&&!!root&&!extra.length,'use prepare|seal|verify PUBLIC_PEM SERIAL ASSETS TAG PREVIOUS_DIR PREVIOUS_TAG HISTORY STANDARD_EXE LIFECYCLE_DIR');
 const opts={key,serial,assets,tag,previousDir,previousTag,history,exe}, facts=await releaseFacts(opts);
 if(op==='prepare')console.log(JSON.stringify(prepare(facts,resolve(root),opts)));
 else if(op==='seal')console.log(JSON.stringify(seal(facts,root)));
 else console.log(JSON.stringify(verifyLifecycleEvidence(facts,root)));
}
