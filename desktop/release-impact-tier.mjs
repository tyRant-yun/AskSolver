// A release tier is a proof about the official adjacent artifacts, not a PR label.
// First release of this policy and every unknown input remain full.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {requiredFieldChecks} from '../scripts/field-acceptance.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const sha=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const commit=x=>typeof x==='string'&&/^[0-9a-f]{40}$/.test(x);
const stable=/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
// Intentional narrow behavior boundary: paths tied to actual existing field checks.
// More React/UI code needs a separately reviewed dependency + behavior proof.
const styles=new Set([
 'src/modules/analysis/HuResearchWorkbench.css',
 'src/modules/analysis/ResearchWorkbench.module.css',
 'src/modules/analysis/RealAnalysisPage.module.css',
 'src/modules/analysis/RangeStudio.module.css',
 'src/modules/analysis/StudyLibraryPanel.module.css',
]);
const staticSite=new Set(['site/index.html','site/en/index.html','site/home.css','site/site.css','site/site.js','site/robots.txt','site/sitemap.xml','site/llms.txt','site/windows/index.html','site/en/windows/index.html','site/windows-installation.md','scripts/site/content.mjs','scripts/site/guides.mjs','scripts/site/home.mjs']);
const doc=p=>['README.md','README.en.md','AGENTS.md','llms.txt'].includes(p)||/^docs\/.+\.md$/.test(p)||staticSite.has(p);
const versionPaths=['package.json','package-lock.json'];
const cssAsset=p=>/^dist\/assets\/[A-Za-z0-9_-]+-[A-Za-z0-9_-]{8}\.css$/.test(p);
const canon=x=>JSON.stringify(x);
function samePatch(previous,target){
 const a=stable.exec(previous||''),b=stable.exec(target||'');
 return !!a&&!!b&&a[1]===b[1]&&a[2]===b[2]&&Number(b[3])>Number(a[3]);
}
function versionOnly(p,prior,next,baseTag,tag) {
 try {
  const a=JSON.parse(prior), b=JSON.parse(next),old=baseTag.slice(1),current=tag.slice(1);
  if(a.version!==old||b.version!==current)return false;
  if(p==='package-lock.json'){
   if(a.packages?.['']?.version!==old||b.packages?.['']?.version!==current)return false;
   a.packages[''].version=b.packages[''].version;
  }
  a.version=b.version;
  return canon(a)===canon(b);
 } catch {return false;}
}
export function classifySource({paths,previousTag,tag,readVersions}){
 if(!Array.isArray(paths)||!paths.length||new Set(paths).size!==paths.length||
   paths.some(p=>typeof p!=='string'||p.includes('\\')||p.split('/').includes('..'))) return {tier:'FULL',reason:'unknown source scope'};
 if(paths.every(doc))return {tier:'NO_BINARY',reason:'documentation or separately served static site only; do not produce a desktop release'};
 if(!samePatch(previousTag,tag))return {tier:'FULL',reason:'not an adjacent same-minor patch'};
 if(!versionPaths.every(p=>paths.includes(p)))return {tier:'FULL',reason:'both release version manifests must be reviewed'};
 const changedStyles=paths.filter(p=>styles.has(p));
 if(!changedStyles.length)return {tier:'FULL',reason:'no currently approved style behavior boundary'};
 for(const p of paths){
  if(doc(p)||styles.has(p))continue;
  if(!versionPaths.includes(p)||!readVersions||!versionOnly(p,...readVersions(p),previousTag,tag))
   return {tier:'FULL',reason:'protected or unknown source input: '+p};
 }
 const fields=requiredFieldChecks(changedStyles);
 if(!fields.length||changedStyles.some(p=>!requiredFieldChecks([p]).length))
  return {tier:'FULL',reason:'no existing field witness for a changed style'};
 return {tier:'UI_CANDIDATE',reason:'all non-style product inputs unchanged except exact manifest version metadata',fields,changedStyles};
}
function entries(x){
 if(!x||typeof x!=='object'||Array.isArray(x))return null;
 const keys=Object.keys(x).sort();
 if(!keys.length||new Set(keys.map(x=>x.toLowerCase())).size!==keys.length||
  keys.some(p=>!sha(x[p])||p.includes('\\')||p.startsWith('/')||p.split('/').some(q=>!q||q==='.'||q==='..')))return null;
 return keys;
}
const metadataKeys=['dirty','id','productCommit','productVersion','uiTree'];
function buildMatches(x,head,tag,tree){
 return x&&Object.keys(x).sort().join('|')===metadataKeys.join('|')&&x.dirty===false&&
 x.productCommit===head&&x.productVersion===tag.slice(1)&&x.uiTree===tree&&commit(tree)&&
 typeof x.id==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x.id)&&!Number.isNaN(Date.parse(x.id));
}
// Only exact stylesheet href references may change in index.html. All other
// characters, script sources and HTML remain byte identical.
function normalizeIndex(text,inventory){
 if(typeof text!=='string'||text.length>1024*1024)return null;
 const linked=new Set(); let valid=true;
 const normalized=text.replace(/(<link\b[^>]*\brel=["']stylesheet["'][^>]*\bhref=["'])(\/assets\/[^"'\s]+\.css)(["'][^>]*>)/g,
  (_,prefix,href,suffix)=>{const p='dist'+href;if(!cssAsset(p)||!inventory[p])valid=false;linked.add(p);return prefix+href.replace(/-[A-Za-z0-9_-]{8}\.css$/,'-<content>.css')+suffix;});
 // Vite may place href before rel: no inferred normalization in that case.
 return valid&&linked.size>0?{normalized,linked}:null;
}
const textHash=(text,digest)=>typeof text==='string'&&hash(text)===digest;
export function classifyArtifacts({source,paths,oldFiles,files,oldBuild,build,oldText,text,base,head,baseTree,headTree,previousTag,tag}){
 if(source.tier!=='UI_CANDIDATE')return {...source,paths};
 const oldKeys=entries(oldFiles),keys=entries(files);
 const full=reason=>({tier:'FULL',reason,paths,fields:source.fields});
 if(!oldKeys||!keys||!commit(base)||!commit(head))return full('missing exact adjacent manifest/source identity');
 for(const p of ['dist/build.json','dist/index.html','CORRESPONDING-SOURCE.md','node.exe','NODE-LICENSE.txt','server.mjs','research.cjs','AskSolver-Workbench.exe','Riverline-CPU-Workbench.exe','components.lock.json','compact/manifest.json','compact/python/python.exe','native/solver-manifest.json','engines/rules/helper.py','Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll'])
  if(!oldFiles[p]||!files[p])return full('required packed entry missing: '+p);
 if(!buildMatches(oldBuild,base,previousTag,baseTree)||!buildMatches(build,head,tag,headTree))return full('packed build identity not established');
 const index='dist/index.html',oldIndex=oldText?.[index],nextIndex=text?.[index];
 if(!textHash(oldIndex,oldFiles[index])||!textHash(nextIndex,files[index]))return full('missing exact stylesheet reference evidence');
 const oldLinks=normalizeIndex(oldIndex,oldFiles),links=normalizeIndex(nextIndex,files);
 if(!oldLinks||!links||oldLinks.normalized!==links.normalized)return full('unproved or unknown HTML difference');
 const changed=[...new Set([...oldKeys,...keys])].filter(p=>oldFiles[p]!==files[p]).sort();
 for(const p of changed){
  if(cssAsset(p)){
   // A new/removed content-addressed style must be referenced by its own index.
   // A changed body under the same content-address is an unproved artifact drift.
   if((oldFiles[p]&&files[p])||(oldFiles[p]&&!oldLinks.linked.has(p))||(files[p]&&!links.linked.has(p)))
    return full('unproved stylesheet identity or reference: '+p);
   continue;
  }
  if(p==='dist/build.json'||p===index)continue;
  if(p==='CORRESPONDING-SOURCE.md'){
   const a=oldText?.[p],b=text?.[p];
   if(textHash(a,oldFiles[p])&&textHash(b,files[p])&&a.includes(base)&&a.replaceAll(base,head)===b)continue;
  }

  return full('protected, unproved, or unknown packed byte drift: '+p);
 }
 if(!changed.some(cssAsset))return full('style source change produced no identified CSS artifact change');
 return {tier:'UI_PATCH',reason:'reviewed style source and exact protected packed bytes unchanged',paths,fields:source.fields,changedEntries:changed,
  oldManifestSha256:hash(canon(oldKeys.map(p=>[p,oldFiles[p]]))),manifestSha256:hash(canon(keys.map(p=>[p,files[p]])))};
}
export function sourceInputs(base,head,previousTag,tag,git=(...args)=>execFileSync('git',args,{encoding:'utf8'})){
 if(!commit(base)||!commit(head))throw Error('Exact source commits required');
 git('merge-base','--is-ancestor',base,head);
 const paths=git('diff','--no-renames','--name-only','-z',base,head,'--').split('\0').filter(Boolean).sort();
 let source;
 try {
  source=classifySource({paths,previousTag,tag,readVersions:p=>[git('show',base+':'+p),git('show',head+':'+p)]});
  // Never infer safety from a pathname when it became a symlink/submodule or executable.
  if(source.tier!=='FULL'){
   for(const p of paths)for(const rev of [base,head]){
    const entry=git('ls-tree','-z',rev,'--',p);
    if(!entry&&source.tier==='UI_CANDIDATE'&&(styles.has(p)||versionPaths.includes(p))){
     source={tier:'FULL',reason:'style or version input added or removed: '+p};break;
    }
    if(entry&&!/^100644 blob [0-9a-f]{40}\t[^\0]+\0$/.test(entry)){
     source={tier:'FULL',reason:'unsupported source mode: '+p};break;
    }
   }
  }
 }catch{source={tier:'FULL',reason:'source scope could not be established'};}
 return {paths,source};
}
// Receipts still use the existing validated per-transport lifecycle. A UI patch
// saves the redundant full-transport VM when the signed delta is available.
export function requiredTransportModes(f){
 const all=f.deltaSha256?['full','delta']:['full'];
 return f.releaseTier?.tier==='UI_PATCH'&&all.length===2?['delta']:all;
}
export function transportScope(f){
 const selected=requiredTransportModes(f);
 return {afterUse:selected,notRequired: f.deltaSha256&&selected.length===1?['full']:[],reason:f.releaseTier?.reason??'default full scope'};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [base,head,previousTag,tag,...extra]=process.argv.slice(2);
 if(extra.length||!stable.test(previousTag||'')||!stable.test(tag||''))throw Error('Use BASE_COMMIT HEAD_COMMIT PREVIOUS_STABLE_TAG TARGET_STABLE_TAG');
 const {source,paths}=sourceInputs(base,head,previousTag,tag);
 console.log(JSON.stringify({base,head,previousTag,tag,source,paths,releaseEvidence:false}));
}
