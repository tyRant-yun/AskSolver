"use strict";
const fs = require("node:fs");
const { join, resolve, dirname, isAbsolute, basename } = require("node:path");
const { createHash } = require("node:crypto");
const { spawn } = require("node:child_process");
const LIMIT = 6 * 1024 * 1024;
const err = code => Object.assign(Error(code), { code });
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const hex = v => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
function regular(path,maxBytes) {
  const st=fs.lstatSync(path);
  if (!st.isFile() || st.isSymbolicLink() || st.size < 1 || st.size > maxBytes ||
      fs.realpathSync(path).toLowerCase()!==resolve(path).toLowerCase()) throw err("RIVER_PROVIDER_INVALID");
  const bytes=fs.readFileSync(path);
  if(bytes.length!==st.size)throw err("RIVER_PROVIDER_INVALID");
  return bytes;
}
function checkPin(file,pin,limit) {
  if(!isAbsolute(file)||!hex(pin)||sha(regular(file,limit))!==pin) throw err("RIVER_PROVIDER_INVALID");
}
const finite = n => typeof n === "number" && Number.isFinite(n);
const range = (n,l,h) => finite(n) && n>=l && n<=h;
const p01 = n => range(n,-1e-10,1+1e-10);
const samePath=(left,right)=>Array.isArray(left)&&left.length===right.length&&left.every((v,i)=>{
  const w=right[i]; return v&&v.action===w.action&&v.card===w.card&&v.toCbb===w.toCbb;
});
function validateOfflineRiverResult(r,q,pin) {
  function expect(v){if(!v)throw err("RIVER_RESULT_INVALID");}
  const lines=q.riverFrameText.trim().split("\n");
  const pot=+lines[2], stack=+lines[3], target=+lines[9];
  const dynamic=q.schema==="river-local-request/2";
  const cap=dynamic?26:20;
  if(dynamic)expect(q.actionProfile==="fo10-dynamic-low-spr-v1" && q.legacyCheckOnly===false &&
    lines[7]==="1/7500/3300,7500/5000/5000" && +lines[4]===100);

  expect(r?.schema===(dynamic?"river-local-result/2":"river-local-result/1")&&r.ready===true&&r.backend==="cuda-cfr-plus"&&
    r.requestId===q.requestId&&r.archiveManifestSha256===q.archiveManifestSha256&&
    r.physicalBoardKey===q.physicalBoardKey&&r.riverFrameSha256===q.riverFrameSha256&&
    samePath(r.path,q.path)&&r.legacyCheckOnly===!dynamic&&r.rootNodeId===0&&
    (!dynamic||r.actionProfile===q.actionProfile)&&
    r.rounds===200&&r.potCbb===pot&&r.stackCbb===stack&&
    r.units==="centered-cbb-at-river-start"&&r.scope==="conditional-local-not-original-continuation");
  const k=r.quality, e=r.evidence;
  expect(k&&k.targetCbb===target&&range(k.halfNashConvCbb,0,target)&&
    Array.isArray(k.rootEvCbb)&&k.rootEvCbb.length===2&&k.rootEvCbb.every(n=>finite(n)&&Math.abs(n)<=(pot/2+stack))&&
    Math.abs(k.rootEvCbb[0]+k.rootEvCbb[1])<1e-6);
  expect(e&&e.workerSha256===pin.workerSha256&&e.enginePinSha256===pin.enginePinSha256&&
    hex(e.shapeSha256)&&hex(e.policySha256)&&hex(e.stateSha256)&&
    (!dynamic||e.shapeToolSha256===pin.shapeToolSha256)&&
    Number.isSafeInteger(e.kernelLaunches)&&e.kernelLaunches>0&&
    Number.isSafeInteger(e.deviceBytes)&&range(e.deviceBytes,1,64*1024*1024));
  expect(Array.isArray(r.nodes)&&r.nodes.length>=2&&r.nodes.length<=cap+1);
  const board=new Set(lines[1].split(","));
  const menu=new Set(["Check","Bet","Raise","Fold","Call"]);
  const idSet=new Set(), incoming=new Map();
  for(const n of r.nodes){
    expect(n&&Number.isSafeInteger(n.id)&&range(n.id,0,cap)&&!idSet.has(n.id)&&
      (n.actor===0||n.actor===1)&&Number.isSafeInteger(n.actorCommittedCbb)&&
      range(n.actorCommittedCbb,0,stack)&&Array.isArray(n.actions)&&n.actions.length>=1&&n.actions.length<=8&&
      Array.isArray(n.rows)&&n.rows.length>=1&&n.rows.length<=1176);
    idSet.add(n.id);
    for(const a of n.actions){
      expect(a&&menu.has(a.action)&&Number.isSafeInteger(a.child)&&range(a.child,n.id+1,cap)&&!incoming.has(a.child));
      if(a.action==="Bet"||a.action==="Raise")expect(Number.isSafeInteger(a.toCbb)&&range(a.toCbb,1,stack));
      else expect(a.toCbb===null);
      incoming.set(a.child,n.id);
    }
    const arity=n.actions.length, combos=new Set();
    const v=n.evCbb;
    expect(v===null||range(v,-pot/2-stack,pot/2+stack));
    if(n.actionFrequencies!==null){
      expect(Array.isArray(n.actionFrequencies)&&n.actionFrequencies.length===arity&&n.actionFrequencies.every(p01)&&
        Math.abs(n.actionFrequencies.reduce((a,b)=>a+b,0)-1)<=1e-7);
    }
    for(const row of n.rows){
      expect(row&&typeof row.hand==="string"&&/^(?:[2-9TJQKA][cdhs]){2}$/.test(row.hand));
      const cards=row.hand.match(/../g), combo=cards.slice().sort().join("");
      expect(cards[0]!==cards[1]&&!cards.some(c=>board.has(c))&&!combos.has(combo)&&
        p01(row.reach)&&p01(row.compatibleMass)&&
        Array.isArray(row.frequencies)&&row.frequencies.length===arity&&row.frequencies.every(p01)&&
        Math.abs(row.frequencies.reduce((a,b)=>a+b,0)-1)<=1e-7&&
        Array.isArray(row.actionEvCbb)&&row.actionEvCbb.length===arity);
      const evOk=v=>range(v,-pot/2-stack-1e-6,pot/2+stack+1e-6);
      expect(row.compatibleMass>0 ? evOk(row.evCbb)&&row.actionEvCbb.every(evOk) :
        row.evCbb===null&&row.actionEvCbb.every(v=>v===null));
      combos.add(combo);
    }
  }
  const root=r.nodes.find(n=>n.id===0);
  const rootWager=Math.min(stack,Math.max(+lines[4],Math.round(pot*.75)));
  expect(root?.actor===0 && root.actions[0].action==="Check" &&
    (dynamic ? root.actions.length===2 && root.actions[1].action==="Bet" &&
      root.actions[1].toCbb===rootWager : root.actions.length===1) &&
    root.actions[0].child===1&&r.nodes.find(n=>n.id===1)?.actor===1&&
    r.nodes.every(n=>n.id===0||incoming.has(n.id))&&
    finite(root.evCbb)&&Math.abs(root.evCbb-k.rootEvCbb[0])<1e-6);
  return r;
}
let active = false;
function createOfflineRiverRunner(profile,schema="river-local-request/1") {
  const dynamic=schema==="river-local-request/2";
  const config=join(profile,dynamic?"offline-river-worker-v2.json":"offline-river-worker.json");
  if(!fs.existsSync(config))return undefined;
  const pin=JSON.parse(regular(config,8192));
  if(pin?.schema!==(dynamic?"riverline-river-worker-mount/2":"riverline-river-worker-mount/1")||typeof pin.python!=="string"||
     typeof pin.worker!=="string"||basename(pin.worker)!=="worker.py")throw err("RIVER_PROVIDER_INVALID");
  const enginePin = join(dirname(pin.worker),"engine-pin.json");
  function verify(){
    checkPin(pin.python,pin.pythonSha256,8*1024*1024);
    checkPin(pin.worker,pin.workerSha256,512*1024);
    checkPin(enginePin,pin.enginePinSha256,128*1024);
    if(dynamic)checkPin(join(dirname(pin.worker),"engine","benchmarks","shape2.py"),pin.shapeToolSha256,256*1024);
  }
  verify();
  return async (request,signal) => {
    if(signal?.aborted)throw err("RIVER_CANCELLED");
    if(request.schema!==schema)throw err("RIVER_PROVIDER_INVALID");
    if(active)throw err("RIVER_BUSY");
    const b=Buffer.from(JSON.stringify(request));
    if(b.length>160000)throw err("RIVER_INPUT_TOO_LARGE");
    verify();
    const folder=fs.mkdtempSync(join(profile,"river-local-"));
    active=true;
    const input=join(folder,"request.json"), output=join(folder,"result.json");
    try {
      fs.writeFileSync(input,b,{flag:"wx",mode:0o600});
      await new Promise((yes,no)=>{
        const child=spawn(pin.python,["-I","-B",pin.worker,"--request",input,"--out",output],{
          shell:false,windowsHide:true,cwd:dirname(pin.worker),
          stdio:["pipe","pipe","pipe"],
        });
        let limit=0, forcedTimer, stopping;
        const stop=code=>{
          if(stopping)return;
          stopping=code;
          child.stdin.write("cancel\n",()=>{});
          forcedTimer=setTimeout(()=>child.kill(),750);
        };
        const cancelled=()=>stop("RIVER_CANCELLED");
        signal?.addEventListener("abort",cancelled,{once:true});
        if(signal?.aborted)cancelled();
        const timer=setTimeout(()=>stop("RIVER_TIMED_OUT"),21_000);
        const consume=data=>{limit+=data.length;if(limit>64*1024)stop("RIVER_PROVIDER_FAILED");};
        child.stdout.on("data",consume);
        child.stderr.on("data",consume);
        child.stdin.on("error",()=>{});
        const clean=()=>{
          signal?.removeEventListener("abort",cancelled);
          clearTimeout(timer);clearTimeout(forcedTimer);
        };
        child.once("error",()=>{clean();no(err("RIVER_PROVIDER_FAILED"));});
        child.once("close",status=>{
          clean();
          if(stopping||status!==0) no(err(stopping||"RIVER_PROVIDER_FAILED"));
          else yes();
        });
      });
      if(signal?.aborted)throw err("RIVER_CANCELLED");
      return validateOfflineRiverResult(JSON.parse(regular(output,LIMIT)), request, pin);
    } finally {
      active=false;
      // Only the three known temporary files created by this task, never the source or catalog.
      for(const file of [input,output,join(folder,"result.incomplete")]){
        try{fs.unlinkSync(file);}catch{}
      }
      try{fs.rmdirSync(folder);}catch{}
    }
  };
}
module.exports = { createOfflineRiverRunner, validateOfflineRiverResult };
