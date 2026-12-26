import {nativeCandidate,checkCef,checkCefRelease} from "./field-native-cef.mjs";
import {createHash} from "node:crypto";
import {readFileSync, statSync, createReadStream} from "node:fs";
import {dirname, isAbsolute, relative, resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";

// Each route lists observations, not test counts. Only changes touching these
// boundaries require a receipt. Docs-only work never needs a Windows install.
const locale = /^(?:src\/i18n\/(?:product-locale|LanguageSelect)|runtime\/(?:desktop-locale|server\.ts)|contracts\/product-locale|scripts\/smoke-desktop-locale|desktop\/test-ui-locale)|^src\/app\/ProductShell|^desktop\/IndependentCpuDesktop\.cs$|(?:[Ll]ocale|[Ll]anguage)(?:[Pp]reference|[Ss]tore|[Ss]ettings)/;
const native = /^(?:runtime\/go-host-entry\.ts|scripts\/field-native-cef\.mjs|desktop\/go\/(?:launcher\/main_windows\.go|host\/(?:(?:native|product|main)_windows\.go|gateway\.go|host\.js|native\/window\.cc)))$/;
const dictionary = /^src\/i18n\//;
const home = "https://tyrant-yun.github.io/AskSolver/";
const guard = (truth, why) => { if (!truth) throw Error(why); };
const origin = raw => { try { const u=new URL(raw); return u.protocol==="http:" && ["localhost","127.0.0.1","[::1]"].includes(u.hostname) && u.origin===raw && !!u.port; } catch { return false; } };
const any = (...rx) => path => rx.some(re=>re.test(path));
const arraysEqual = (a,b) => Array.isArray(a) && JSON.stringify(a) === JSON.stringify(b);
const snapshot = x => typeof x==="string" && x.length>0;

export const surfaces = {
  setup: ["new-study","range-editor","action-tree","preflight-error"],
  library: ["existing-study","strategy","details","chance-report","unavailable-metric"],
  assistant: ["assistant","model-settings","memory","practice","unavailable-state"],
};
const coverage = section => row => surfaces[section].every(screen => {
  const s=row.screens?.[screen];
  return s?.locale==="en" && s.rendered===true && s.visibleTexts>0 && s.accessibleLabels>0 &&
    arraysEqual(s.untranslated,[]) && typeof s.artifact==="string" && row.artifacts.some(a=>a.file===s.artifact);
}) && (section!=="library" || (snapshot(row.beforeFacts) && row.beforeFacts===row.afterFacts));
const matrix = {
 "LOC-SITE": {paths:any(locale,native,/^desktop\/go\/host\/native\/actions\.h$/,/^src\/app\/.*[Oo]fficial[Ss]ite/,/^desktop\/.*[Oo]fficial[Ss]ite/), platform:"windows-webview2",
   check:(r,read)=>{
     const log=read(r.trace).toString("utf8"), lines=log.trim().split(/\r?\n/);
     const launches=lines.filter(l=>l.startsWith("HANDOFF ")).map(l=>l.slice(8));
     return arraysEqual(launches,[home,home+"en/"]) && arraysEqual(r.handoffs,launches) &&
       ["en","zh-CN"].every(locale=>lines.some(l=>l.startsWith("MESSAGE http://127.0.0.1:") && l.endsWith(" asksolver-official-site:"+locale))) &&
       r.deniedLaunches===0 && r.trustedClicks===2 && r.routePreserved===true && r.draftPreserved===true;
   }},
 "LOC-PERSIST": {paths:any(locale,native), platform:"windows-desktop",
   check:(r,read)=>{
     const {webView2,stages:s,disk}=JSON.parse(read(r.trace).toString("utf8"));
     if(!webView2 || !Array.isArray(s) || s.length!==5) return false;
     const [a,b,c,zh,en]=s;
     return ["en","zh-CN"].includes(a.before) && ["en","zh-CN"].includes(a.after) && a.before!==a.after &&
       a.host!==b.host && a.host===c.host && [a,b,c].every(x=>origin(x.origin)) &&
       new Set([a,b,c].map(x=>x.origin)).size===3 && b.before===a.after && b.after===a.before &&
       c.before===a.before && c.after===c.before && disk?.schema==="asksolver.ui-locale/1" && disk.locale===c.after &&
       zh.qaThreadUiCulture==="zh-TW" && zh.before==="zh-CN" && en.qaThreadUiCulture==="en-US" && en.before==="en";
   }},
 "DRAFT-EMPTY": {paths:any(/(?:study-draft|study-input-validation|study-templates|StudyEditor|StudySetup|study-blank-draft)/i), platform:"browser",
   check:r=>arraysEqual(r.freshInputs,["","","",0,0]) && r.allowedAfterThreeFields===false && r.allowedAfterBothRanges===true &&
     snapshot(r.templateExpected) && r.templateExpected===r.templateActual && snapshot(r.restoreExpected) && r.restoreExpected===r.restoreActual},
 "LOC-SETUP": {paths:any(dictionary,/^src\/modules\/analysis\/(StudyEditor|RangeStudio|StudySetup|StudyCompute|StudyTree|TreeEditor|SolverSetup)/i), platform:"browser",check:coverage("setup")},
 "LOC-LIBRARY": {paths:any(dictionary,/^src\/modules\/(?:analysis|study|strategy)\/.*(?:Library|Strategy|Report|Detail|Workbench|AnalysisPage|ActionLine|ResidentStudy)/i), platform:"browser",check:coverage("library")},
 "LOC-ASSISTANT": {paths:any(dictionary,/^src\/modules\/(?:play|teaching)\//,/^src\/modules\/analysis\/(?:Agent|Learning|Practice|Assistant)/i), platform:"browser",check:coverage("assistant")},
};
export const requiredFieldChecks = paths => Object.entries(matrix).filter(([,spec])=>paths.some(p=>spec.paths(p) ||
  /^scripts\/(?:product-delivery|field-acceptance)\.mjs$/.test(p))).map(([id])=>id);
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
export async function verifyPublishedNative(paths,head,receiptPath,exe) {
  const observations={};
  const required=inspectField(paths,head,receiptPath,observations);
  if (!required.includes("LOC-SITE") && !required.includes("LOC-PERSIST")) return required;
  const {release,candidate}=observations;
  const digest=createHash("sha256");
  for await(const chunk of createReadStream(exe)) digest.update(chunk);
  guard(release?.head===head && release.exeSha256===digest.digest("hex"),"Win64 release evidence missing or attached to another EXE");
  const evidenceBase=dirname(resolve(receiptPath));
  const log=release.trace;
  guard(typeof log?.file==="string" && /^[a-zA-Z0-9_-]+\.(?:json|log|txt)$/.test(log.file),"Expected a bound package observation log");
  const trace=readFileSync(resolve(evidenceBase,log.file));
  guard(hash(trace)===log.sha256,"Package observation log changed");
  const actual=JSON.parse(trace.toString("utf8").replace(/^\uFEFF/,""));
  guard(actual.exeSha256===release.exeSha256 && actual.head===head,"Package observation identifies another build");
  if(required.includes("LOC-SITE")) guard(actual.clickSource==="standard-exe" &&
    arraysEqual(actual.systemBrowserUrls,[home,home+"en/"]),"Both real OS browser launches from the standard EXE are required (WebView probe is not OS evidence)");
  if(required.includes("LOC-PERSIST")) guard(actual.session==="standard-exe" && actual.restartPreferencePreserved===true &&
    origin(actual.fromOrigin) && origin(actual.toOrigin) && actual.fromOrigin!==actual.toOrigin,"Packaged cross-port restart not proven");
  if(candidate) checkCefRelease(actual,candidate,observations,required.includes("LOC-SITE"));
  return required;
}
export function verifyFieldEvidence(paths, head, receiptPath) {
  return inspectField(paths,head,receiptPath,{});
}
function inspectField(paths, head, receiptPath, observations) {
  const ids=requiredFieldChecks(paths);
  if(!ids.length) return [];
  guard(receiptPath, "Missing field evidence: " + ids.join(", "));
  const raw=readFileSync(receiptPath,"utf8").replace(/^\uFEFF/,"");
  const receipt=JSON.parse(raw), base=dirname(resolve(receiptPath));
  guard(receipt.version===1 && /^[0-9a-f]{40}$/.test(head) && receipt.head===head && Array.isArray(receipt.records),"Field evidence is not from this candidate HEAD");
  const isNative=id=>id==="LOC-SITE" || id==="LOC-PERSIST";
  observations.release=receipt.release;
  if(ids.some(isNative)) observations.candidate=nativeCandidate(head);
  for(const id of ids) {
    const records=receipt.records.filter(r=>r?.id===id), r=records[0], spec=matrix[id];
    const cef=isNative(id) && observations.candidate;
    guard(records.length===1 && r.platform===(cef?"windows-nativecef":spec.platform) && r.head===head && Array.isArray(r.artifacts) && r.artifacts.length>0, id+": missing or ambiguous field run");
    const bound=new Map();
    for(const a of r.artifacts) {
      guard(typeof a.file==="string" && !isAbsolute(a.file) && !a.file.includes(":") &&
        !a.file.split(/[\\/]/).includes("..") && /^[0-9a-f]{64}$/.test(a.sha256),id+": invalid artifact descriptor");
      const file=resolve(base,a.file), rel=relative(base,file);
      guard(rel && !isAbsolute(rel) && rel!==".." && !rel.startsWith("../") && !rel.startsWith("..\\"),id+": artifact outside receipt");
      const len=statSync(file).size;
      guard(len>0 && len<=64*1024*1024 && hash(readFileSync(file))===a.sha256,id+": changed, missing or empty artifact");
      bound.set(a.file,file);
    }
    const read=name=>{guard(bound.has(name),id+": trace must be a bound artifact");return readFileSync(bound.get(name));};
    if(cef) {
      try { checkCef(r,read,cef,observations); }
      catch (error) { throw Error(id+": "+error.message,{cause:error}); }
    } else guard(spec.check(r,read), id+": observed user behavior does not satisfy the contract");
  }
  return ids;
}
if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const [mode,base,head,receipt,exe]=process.argv.slice(2);
  guard(["plan","check","release"].includes(mode) && [base,head].every(x=>/^[0-9a-f]{40}$/.test(x||"")),"Use plan|check|release BASE_SHA HEAD_SHA [receipt.json] [standard.exe]");
  const paths=execFileSync("git",["diff","--no-renames","--name-only","-z",base,head,"--"],{encoding:"utf8"}).split("\0").filter(Boolean);
  console.log(mode==="plan"?requiredFieldChecks(paths):mode==="release"?await verifyPublishedNative(paths,head,receipt,exe):verifyFieldEvidence(paths,head,receipt));
}
