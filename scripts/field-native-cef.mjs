import {execFileSync} from "node:child_process";

const nativeSources = [
  "desktop/go/host/product_windows.go", "desktop/go/host/native_windows.go",
  "desktop/go/host/native/window.cc", "desktop/go/launcher/main_windows.go",
];
const home = "https://tyrant-yun.github.io/AskSolver/";
const windowExe = "AskSolverWindow.exe";
const hostExe = "AskSolver.exe";
const digest = value => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const empty = value => Array.isArray(value) && value.length === 0;
const positive = n => Number.isSafeInteger(n) && n > 0;
const exact = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const requireFact = (value,why) => { if (!value) throw Error(why); };

// A receipt must never choose the weaker of two host contracts. The C# source
// still ships in the DesktopV1 tree, so its presence alone cannot decide this.
export function nativeCandidate(head) {
  const git = (...args) => execFileSync("git",args,{encoding:"utf8"});
  const {version} = JSON.parse(git("show",head+":package.json"));
  const legacy = "desktop/IndependentCpuDesktop.cs";
  const files = new Set(git("ls-tree","-z","--name-only",head,"--",legacy,...nativeSources).split("\0"));
  if (/^0\.[0-3]\.\d+$/.test(version) && files.has(legacy) && !nativeSources.some(f=>files.has(f))) return null;
  requireFact(/^(?:0\.(?:[4-9]|\d{2,})|[1-9]\d*\.\d+)\.\d+$/.test(version) && nativeSources.every(f=>files.has(f)),
    "Unknown or incomplete desktop host in candidate");
  return {head,version,uiTree:git("rev-parse",head+":src").trim()};
}

function observeRun(run, candidate, installed) {
  const {build,processes} = run;
  requireFact(build?.productCommit===candidate.head && build.productVersion===candidate.version &&
    build.uiTree===candidate.uiTree && build.dirty===false && Number.isFinite(Date.parse(build.id)), "wrong live build");
  const port = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})$/.exec(run.origin)?.[1];
  requireFact(port && Number(port)<=65535 && run.noAuthStatus===403 && empty(run.debugPorts) && empty(run.webView2),
    "expected an isolated product gateway without a debug port or WebView2");
  requireFact(typeof run.startedAt==="string" && Number.isFinite(Date.parse(run.startedAt)) && run.exitCode===0 &&
    empty(run.remainingPids), "missing cold start or clean shutdown");
  requireFact([run.exeSha256,run.zipSha256,run.dataPathSha256,run.entryPathSha256].every(digest), "incomplete installation identity");
  requireFact(Array.isArray(processes) && processes.every(p=>positive(p.pid) && positive(p.ppid) && p.name &&
    !/webview2/i.test(p.name) && digest(p.sha256)) && new Set(processes.map(p=>p.pid)).size===processes.length,
    "invalid process snapshot");
  const win = processes.filter(p=>p.name===windowExe && p.visible===true && positive(p.hwnd));
  requireFact(win.length===1,"expected one visible CEF window");
  const [{pid,ppid,modules,sha256}] = win;
  const host = processes.find(p=>p.pid===ppid && p.name===hostExe);
  const entry = processes.find(p=>p.pid===host?.ppid);
  const node = processes.find(p=>p.ppid===ppid && p.name==="node.exe");
  const renderer = processes.some(p=>p.ppid===pid && p.name===windowExe && p.type==="renderer" && p.sha256===sha256);
  const installer = "AskSolver-"+candidate.version+"-win-x64.exe";
  requireFact(host && node && renderer && entry?.name===(installed?hostExe:installer) &&
    (installed ? entry.sha256!==run.exeSha256 : entry.sha256===run.exeSha256),
    "wrong installer, installed launcher, host, backend or renderer");
  requireFact(digest(modules?.["libcef.dll"]) && digest(modules["AskSolverWindow.dll"]) &&
    !Object.keys(modules).some(name=>/webview2/i.test(name)), "missing loaded native CEF modules");
  // Include the UI build id: two builds of the same commit need not be the same package.
  return {exe:run.exeSha256,zip:run.zipSha256,build:build.id,host:host.sha256,node:node.sha256,
    window:sha256,cef:modules["libcef.dll"],native:modules["AskSolverWindow.dll"]};
}

function locale(snapshot, expected, persisted) {
  const en = expected==="en";
  requireFact(snapshot?.study===(en?"Study":"研究") && snapshot.selected===(en?"English (Preview)":"中文"),
    "unexpected visible language or selector");
  requireFact(persisted ? snapshot.disk?.schema==="asksolver.ui-locale/1" && snapshot.disk.locale===expected :
    snapshot.disk===null, "missing, unexpected or incompatible locale preference");
}

function verifyRestarts(runs) {
  const [a,b,c,zh,en] = runs;
  requireFact(new Set([a.origin,b.origin,c.origin]).size===3 && Date.parse(a.startedAt)<Date.parse(b.startedAt) &&
    Date.parse(b.startedAt)<Date.parse(c.startedAt), "three cold starts on distinct ports required");
  requireFact(a.dataPathSha256===b.dataPathSha256 && b.dataPathSha256===c.dataPathSha256 &&
    a.entryPathSha256!==b.entryPathSha256 && a.entryPathSha256===c.entryPathSha256 &&
    new Set([a.dataPathSha256,zh.dataPathSha256,en.dataPathSha256]).size===3, "wrong entry points or data homes");
  const system = run => {
    requireFact(typeof run.intl==="string" && /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(run.intl), "missing Node Intl locale");
    return /^zh(?:-|$)/i.test(run.intl) ? "zh-CN" : "en";
  };
  const initial = system(a), alternate = initial==="en"?"zh-CN":"en";
  requireFact(system(b)===initial && system(c)===initial && system(zh)==="zh-CN" && system(en)==="en" && /^en(?:-|$)/i.test(en.intl),
    "default languages must come from the installed runtime");
  locale(a.before,initial,false);
  locale(a.after,alternate,true);
  locale(b.before,alternate,true);
  locale(b.after,initial,true);
  locale(c.before,initial,true);
  locale(c.after,initial,true);
  for (const run of [zh,en]) {
    locale(run.before,system(run),false);
    locale(run.after,system(run),false);
  }
}

function verifyClicks({clicks}, confirm) {
  requireFact(Array.isArray(clicks) && clicks.length===2,"need two native brand clicks");
  for (const [i,target] of [home,home+"en/"].entries()) {
    const {brand,trusted,defaultButton,choice,before,after,systemBrowserUrls,target:observed} = clicks[i];
    requireFact(trusted===true && observed===target && brand===(i?"Open the AskSolver website":"打开 AskSolver 官网") &&
      defaultButton==="no" && choice===(confirm?"yes":"no") && exact(systemBrowserUrls,confirm?[target]:[]),
      "unexpected brand, dialog, decision or OS handoff");
    requireFact(before?.route==="/solver/real" && after?.route===before.route && digest(before.draftSha256) &&
      before.draftSha256===after.draftSha256,"navigation or draft changed");
  }
}

function verifyDenied({attempts,modules}, identity) {
  requireFact(modules?.["libcef.dll"]===identity.cef && modules["AskSolverWindow.dll"]===identity.native &&
    Array.isArray(attempts) && attempts.some(a=>a.target===home && a.gesture===false) &&
    attempts.some(a=>a.target===home+"?x" && a.gesture===true) &&
    attempts.every(a=>empty(a.dialogs) && empty(a.systemBrowserUrls)), "missing CEF rejection or unexpected dialog/launch");
}

export function checkCef(record, read, candidate, observations) {
  const parse = file => JSON.parse(read(file).toString("utf8").replace(/^\uFEFF/,""));
  const site = record.id==="LOC-SITE";
  const {schema,runs,denied} = parse(record.trace);
  requireFact(schema==="asksolver.cef-field/1" && Array.isArray(runs) && runs.length===(site?1:5) &&
    new Set(runs).size===runs.length, "incomplete native run list");
  const samples = runs.map(parse);
  samples.forEach((run,i)=>{
    const identity = observeRun(run,candidate,!site && i===1);
    observations.identity ??= identity;
    requireFact(exact(identity,observations.identity), "different packages or windows in one receipt");
  });
  if (site) {
    verifyClicks(samples[0],false);
    verifyDenied(parse(denied),observations.identity);
  } else {
    verifyRestarts(samples);
    observations.origins = samples.slice(0,2).map(s=>s.origin);
  }
}

export function checkCefRelease(actual, candidate, observations, site) {
  requireFact(actual.exeSha256===observations.identity.exe, "Packaged CEF runs identify another installer");
  if (observations.origins)
    requireFact(exact([actual.fromOrigin,actual.toOrigin],observations.origins), "Packaged restart does not match CEF observations");
  if (site) {
    try {
      requireFact(actual.siteRun && exact(observeRun(actual.siteRun,candidate,false),observations.identity),
        "release requires a real run of the same CEF package");
      verifyClicks(actual.siteRun,true);
    } catch (error) { throw Error("LOC-SITE: "+error.message,{cause:error}); }
  }
}
