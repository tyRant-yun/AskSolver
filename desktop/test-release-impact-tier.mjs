import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {classifySource,classifyArtifacts,requiredTransportModes,sourceInputs} from './release-impact-tier.mjs';
import {verifiedReleaseCI} from './release-ci-evidence.mjs';
const h=s=>createHash('sha256').update(s).digest('hex');
const base='1'.repeat(40),head='2'.repeat(40),baseTree='3'.repeat(40),headTree='4'.repeat(40);
const previousTag='v0.3.8', tag='v0.3.9';
const style='src/modules/analysis/RealAnalysisPage.module.css';
const source=(paths=[style,'package.json','package-lock.json'],versions)=>
 classifySource({paths,previousTag,tag,readVersions:versions??(p=>p==='package.json'?[JSON.stringify({version:'0.3.8',scripts:{test:'same'}}),JSON.stringify({version:'0.3.9',scripts:{test:'same'}})]:['{"version":"0.3.8","packages":{"":{"version":"0.3.8"}}}','{"version":"0.3.9","packages":{"":{"version":"0.3.9"}}}'])});
function sample(){
 const oldCss='dist/assets/index-aaaaaaaa.css',css='dist/assets/index-bbbbbbbb.css';
 const oldBuild={dirty:false,id:'2026-12-25T00:00:00.000Z',productCommit:base,productVersion:'0.3.8',uiTree:baseTree};
 const build={dirty:false,id:'2026-12-25T01:00:00.000Z',productCommit:head,productVersion:'0.3.9',uiTree:headTree};
 const p='dist/index.html',g='CORRESPONDING-SOURCE.md';
 const oldText={[p]:'<script src="/assets/index-00000000.js"></script><link rel="stylesheet" href="/assets/index-aaaaaaaa.css">',[g]:'exact product '+base};
 const text={[p]:oldText[p].replace('aaaaaaaa','bbbbbbbb'),[g]:oldText[g].replace(base,head)};
 const protectedFiles=Object.fromEntries(['node.exe','NODE-LICENSE.txt','server.mjs','research.cjs','components.lock.json','native/solver-manifest.json','engines/rules/helper.py','Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll','AskSolver-Workbench.exe','Riverline-CPU-Workbench.exe','compact/python/python.exe','compact/manifest.json','gpu/resident-manifest.json','runtime/restore.js','dist/assets/index-00000000.js'].map(p=>[p,h(p)]));
 return {source:source(),paths:[style,'package.json','package-lock.json'],oldFiles:{...protectedFiles,[oldCss]:h('a'),[p]:h(oldText[p]),[g]:h(oldText[g]),'dist/build.json':h(JSON.stringify(oldBuild))},files:{...protectedFiles,[css]:h('b'),[p]:h(text[p]),[g]:h(text[g]),'dist/build.json':h(JSON.stringify(build))},oldBuild,build,oldText,text,base,head,baseTree,headTree,previousTag,tag};
}
test('only reviewed no-binary or style/version source changes can lower risk',()=>{
 assert.equal(source(['README.md','site/home.css','scripts/site/content.mjs','scripts/site/guides.mjs','scripts/site/home.mjs','site/en/windows/index.html','site/windows-installation.md']).tier,'NO_BINARY');
 assert.equal(source().tier,'UI_CANDIDATE');
 for(const p of ['public/asset.png','runtime/server.ts','desktop/UpdateBootstrap.cs','src/persistence/store.ts','src/modules/analysis/RangeStudio.tsx','contracts/solver/resident-worker.json','src/styles/global.css','desktop/release-impact-tier.mjs','site/media/asksolver.svg','package-lock.json.new'])
  assert.equal(source([...new Set([style,'package.json','package-lock.json',p])]).tier,'FULL',p);
 assert.equal(source([style,'package.json','package-lock.json'],()=>['{"version":"0.3.8","x":1}','{"version":"0.3.9","x":2}']).tier,'FULL');
 assert.equal(classifySource({paths:[style],previousTag,tag:'v0.4.0'}).tier,'FULL');
 assert.equal(source([]).tier,'FULL');
 const git=(...args)=>args[0]==='diff'?style+'\0':args[0]==='ls-tree'?'120000 blob '+base+'\t'+style+'\0':'';
 assert.equal(sourceInputs(base,head,previousTag,tag,git).source.tier,'FULL');
});
test('known style source edits must be ordinary files on both adjacent trees',()=>{
 const paths=[style,'package.json','package-lock.json'];
 const git=(...args)=>{
  if(args[0]==='diff')return paths.join('\0')+'\0';
  if(args[0]==='show'){const version=args[1].startsWith(base)?'0.3.8':'0.3.9';return JSON.stringify(args[1].endsWith(':package-lock.json')?{version,packages:{'':{version}}}:{version});}
  if(args[0]==='ls-tree')return args[2]===base&&args[4]===style?'':'100644 blob '+base+'\t'+args[4]+'\0';
  return '';
 };
 assert.equal(sourceInputs(base,head,previousTag,tag,git).source.tier,'FULL');
 const both=(...args)=>args[0]==='ls-tree'?'100644 blob '+base+'\t'+args[4]+'\0':git(...args);
 assert.equal(sourceInputs(base,head,previousTag,tag,both).source.tier,'UI_CANDIDATE');
});
test('an unlinked new hashed CSS or mutation under the same content-address must remain full',()=>{
 const unlinked=sample();unlinked.files['dist/assets/background-cccccccc.css']=h('other CSS');
 assert.equal(classifyArtifacts(unlinked).tier,'FULL');
 const unchangedPath=sample();
 const css='dist/assets/index-aaaaaaaa.css';
 unchangedPath.files[css]=h('changed despite identical content-address');
 delete unchangedPath.files['dist/assets/index-bbbbbbbb.css'];
 unchangedPath.text['dist/index.html']=unchangedPath.oldText['dist/index.html'];
 unchangedPath.files['dist/index.html']=unchangedPath.oldFiles['dist/index.html'];
 assert.equal(classifyArtifacts(unchangedPath).tier,'FULL');
});
test('actual adjacent bytes and generated identity must prove scope',()=>{
 const valid=classifyArtifacts(sample());assert.equal(valid.tier,'UI_PATCH');
 assert.deepEqual(requiredTransportModes({releaseTier:valid,deltaSha256:h('delta')}),['delta']);
 assert.deepEqual(requiredTransportModes({releaseTier:valid}),['full']);
 const changes=[
  x=>{delete x.oldFiles},x=>{delete x.files['node.exe']},x=>{x.files['node.exe']=h('other node')},
  x=>{x.files['compact/python/__pycache__/new.pyc']=h('unexpected cache')},
  x=>{x.files['compact/python/python.exe']=h('runtime')},x=>{x.files['server.mjs']=h('only version? unproved')},
  x=>{x.files['gpu/resident-manifest.json']=h('pin')},x=>{x.files['compact/manifest.json']=h('pin')},
  x=>{x.files['AskSolver-Workbench.exe']=h('new native')},x=>{x.files['dist/assets/index-00000000.js']=h('unproved JS drift')},
  x=>{x.files['dist/assets/index-00000001.js']=h('new script')},x=>{x.oldBuild.productCommit=head},
  x=>{x.build.uiTree=baseTree},x=>{x.files['NODE-LICENSE.txt']=h('license')},
  x=>{x.text['CORRESPONDING-SOURCE.md']+='modified';x.files['CORRESPONDING-SOURCE.md']=h(x.text['CORRESPONDING-SOURCE.md'])},
  x=>{x.text['dist/index.html']='<script src="evil"></script>'+x.text['dist/index.html'];x.files['dist/index.html']=h(x.text['dist/index.html'])},
  x=>{x.files['dist/index.html']=h('unbound')},x=>{x.files['NODE.EXE']=h('duplicate')},
 ];
 for(const mutate of changes){const x=sample();mutate(x);const result=classifyArtifacts(x);assert.equal(result.tier,'FULL',result.reason);assert.deepEqual(requiredTransportModes({releaseTier:result,deltaSha256:h('delta')}),['full','delta']);}
});
test('canonical positive CI bound to exact tested merge tree, not arbitrary check success',()=>{
 const tested='5'.repeat(40);
 const job={id:11,run_id:10,run_attempt:1,head_sha:tested,name:'product-snapshot-and-delivery',status:'completed',conclusion:'success'};
 const run={id:10,path:'.github/workflows/product-evidence.yml',event:'pull_request',head_sha:tested,status:'completed',conclusion:'success',run_attempt:1};
 const pr={state:'MERGED',baseRefName:'main',mergeCommit:{oid:head},headRefOid:tested,statusCheckRollup:[{__typename:'CheckRun',name:job.name,workflowName:'Product evidence',status:'COMPLETED',conclusion:'SUCCESS',detailsUrl:'https://github.com/tyrant-yun/asksolver/actions/runs/10/job/11'}]};
 const r={'git/ref/heads/main':{object:{sha:head}},['git/commits/'+head]:{tree:{sha:headTree}},['commits/'+head+'/pulls']:[{number:7,merge_commit_sha:head,merged_at:'now',base:{ref:'main',repo:{full_name:'tyRant-yun/AskSolver'}},head:{sha:tested}}],['git/commits/'+tested]:{tree:{sha:headTree}},'actions/runs/10':run,'actions/jobs/11':job};
 assert.equal(verifiedReleaseCI(head,headTree,p=>r[p],()=>pr).testedCommit,tested);
 for(const mutate of [x=>x['git/ref/heads/main'].object.sha=base,x=>x['git/commits/'+tested].tree.sha=baseTree,x=>x['actions/runs/10'].head_sha=base,x=>x['actions/jobs/11'].conclusion='failure',x=>x['commits/'+head+'/pulls']=[]]){
  const x=structuredClone(r);mutate(x);assert.throws(()=>verifiedReleaseCI(head,headTree,p=>x[p],()=>pr));
 }
 assert.throws(()=>verifiedReleaseCI(head,headTree,p=>r[p],()=>({...pr,statusCheckRollup:[]})));
});
