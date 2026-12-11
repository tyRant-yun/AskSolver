import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { closeSync, fsyncSync, linkSync, lstatSync, openSync, readFileSync,
  realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { probeIndependentEngine } from "./independent-probe.mjs";

const protocol = "riverline-independent-attempt/1";
const cap = 8 * 1024 * 1024;
const frameCap = 65_536;
const receiptCap = 12 * 1024 * 1024;
const resultLimit = job => job.street === "flop-factored" ? 2 * cap : cap;
const archiveLimit = job => job.street === "flop-factored" ? 2 * receiptCap : receiptCap;
const digest = (x) => createHash("sha256").update(x).digest("hex");
const requireThat = (yes, label) => { if (!yes) throw Error("INDEPENDENT_JOB: " + label); };
const hex = (x) => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
const card = /^[2-9TJQKA][cdhs]$/;
const id = /^[A-Za-z0-9_-]{1,80}$/;
const cardIndex = c => "23456789TJQKA".indexOf(c[0])*4+"cdhs".indexOf(c[1]);
const key = v => [v.slice(0,2),v.slice(2,4)].sort((a,b)=>cardIndex(a)-cardIndex(b)).join("");

function checkJob(job) {
  requireThat(job && Object.keys(job).sort().join() === "args,attempt,jobId,specHash,street", "unexpected job fields");
  const {jobId,attempt,street,args,specHash} = job;
  requireThat(typeof jobId==="string" && id.test(jobId)
    && Number.isSafeInteger(attempt) && attempt>=1 && attempt<=10_000, "invalid identity");
  requireThat(street==="turn" || street==="river" || street==="flop" || street==="flop-factored", "unsupported street");
  requireThat(Array.isArray(args) && args.length===(street==="river"?9:street==="turn"?10:11)
    && args.every((a,i)=>typeof a==="string" && /^[!-~]+$/.test(a)
      && a.length<=([4,5].includes(i)?24*1024:4096))
    && args.join("\n").length+128<=frameCap, "invalid native spec");
  const board=args[0].split(",");
  requireThat(board.length===(street==="river"?5:street==="turn"?4:3) && new Set(board).size===board.length && board.every(x=>card.test(x)), "invalid board");
  requireThat(hex(specHash) && specHash===digest(JSON.stringify([street,args])), "spec hash mismatch");
  requireThat(/^[1-9]\d*$/.test(args.at(-2)) && Number.isSafeInteger(Number(args.at(-2)))
    && Number.isFinite(Number(args.at(-1))) && Number(args.at(-1))>=0, "invalid stopping criteria");
  return {jobId,attempt,street,specHash,args:[...args],board};
}

function verifySnapshot(bytes, job) {
  requireThat(Buffer.isBuffer(bytes) && bytes.length>0 && bytes.length<=resultLimit(job), "invalid snapshot length");
  const t = bytes.toString("utf8");
  const lines=t.trimEnd().split(/\r?\n/);
  const head=lines[0]?.split("\t");
  const tail=lines.at(-1)?.split("\t");
  const start=job.street==="flop-factored"?"flop":job.street;
  const rounds=Number(head?.[2]);
  requireThat(head?.length===3 && head[0]===start+"-policy" && head[1]===(start==="flop"?"1":"2")
    && Number.isSafeInteger(rounds) && rounds>0 && rounds<=Number(job.args.at(-2)), "snapshot version/rounds mismatch");
  requireThat(lines[1]==="game\t"+String(Number(job.args[1])), "snapshot pot mismatch");
  requireThat(job.board.every((c,i)=>lines[i+2]==="board\t"+cardIndex(c)), "snapshot board mismatch");
  let pos=2+job.board.length;
  for (let p=0;p<2;p++) {
    const req=job.args[p+4].split(",").map(x=>x.split(":"));
    requireThat(req.every(([h,w],i)=>h?.length===4 && card.test(h.slice(0,2)) && card.test(h.slice(2,4))
      && Number.isFinite(Number(w)) && Number(w)>0 && req[i].length===2), "invalid requested ranges");
    const high=Math.max(...req.map(x=>Number(x[1])));
    const expected=new Map(req.map(([h,w])=>[key(h),Number(w)/high]));
    requireThat(expected.size===req.length, "duplicate range input");
    for (let i=0;i<req.length;i++) {
      const row=lines[pos++]?.split("\t");
      const w=Number(row?.[4]), match=expected.get(row?.[3]);
      requireThat(row?.length===5 && row[0]==="hand" && row[1]===String(p) && row[2]===String(i)
         && match!==undefined && w>0 && Math.abs(w-match)<=1e-12*match, "snapshot range mismatch");
      expected.delete(row[3]);
    }
  }
  requireThat(lines[pos]?.startsWith("act\t0\t") && lines.some(x=>x.startsWith("policy\t0\t")), "missing root rows");
  requireThat(tail?.length===6 && tail[0]==="values"
    && tail.slice(1).every(x=>x!=="" && Number.isFinite(Number(x))), "invalid audit footer");
  const [e0,e1,b0,b1,q]=tail.slice(1).map(Number);
  requireThat(Math.abs(e0+e1)<1e-8 && Math.abs((b0+b1)/2-q)<1e-8
     && q>=0 && q<=Number(job.args.at(-1)), "unacceptable audit result");
  return {rounds,halfNashConvCbb:q};
}

function dest(root,job) {
  requireThat(typeof root==="string" && isAbsolute(root), "absolute archive root required");
  const actual=realpathSync(root);
  const canonical=resolve(root);
  requireThat(process.platform==="win32"?actual.toLowerCase()===canonical.toLowerCase():actual===canonical, "redirected archive root");
  return join(actual,job.jobId+"."+job.attempt+".json");
}

async function runNative(file, args, options, onProgress, frame=null) {
  let child;
  const result=new Promise((resolve,reject)=>{
    child=execFile(file,args,options,(e,stdout,stderr)=>e?reject(Object.assign(e,{stderr})):resolve({stdout,stderr}));
  });
  // Wait for actual close even when abort is reported before the child exits.
  const close=new Promise(resolve=>child.once("close",resolve));
  if (onProgress) child.stderr.on("data", x=>onProgress(String(x)));
  // Close before waiting: the guarded native parser requires an exact EOF.
  // execFile still reports the actual exit/error and stderr on failed writes.
  child.stdin.on("error", error=>{
    if (!["EPIPE","EINVAL","ERR_STREAM_DESTROYED"].includes(error.code)) child.kill();
  });
  child.stdin.end(frame ?? undefined);
  try { return await result; } finally { await close; }
}

/** Unwired bounded integration path. Committed archive is a research snapshot. */
export async function solveIndependentAttempt({installRoot,pin,job,outputRoot,timeoutMs,signal,onProgress,maxMemoryBytes=null,sourceInputHash=null,workbenchFlop=false}) {
  const checked=checkJob(job);
  requireThat(Number.isSafeInteger(timeoutMs) && timeoutMs>=1 && timeoutMs<=(checked.street==="flop-factored"?240_000:120_000), "invalid time budget");
  requireThat(maxMemoryBytes===null || (Number.isSafeInteger(maxMemoryBytes) && maxMemoryBytes>=1 &&
    maxMemoryBytes<=4_294_967_296), "invalid native process memory ceiling");
  requireThat(sourceInputHash===null || hex(sourceInputHash), "invalid product input hash");
  const final=dest(outputRoot,checked);
  const end=performance.now()+timeoutMs;
  const remaining=()=>{
    signal?.throwIfAborted();
    const time=Math.floor(end-performance.now());
    requireThat(time>0,"overall deadline exceeded");
    return time;
  };
  remaining();
  const engine=await probeIndependentEngine(installRoot,pin,AbortSignal.any(
    [AbortSignal.timeout(remaining()), ...(signal?[signal]:[])]));
  const guard=maxMemoryBytes===null?[]:["--memory-limit",String(maxMemoryBytes)];
  // The pinned engine declares its exact guarded schedule. The saved
  // input and immutable snapshot keep the existing turn wire contract.
  if(checked.street==="river") requireThat(maxMemoryBytes!==null &&
    engine.capabilities.includes("bounded-river-tsv/2"),"guarded standalone river is not available");
  const typedRaises=checked.args.slice(6,-2).some(menu=>menu.split("/").slice(3).some(s=>/[@x]|jam/.test(s)));
  if(typedRaises) requireThat(engine.capabilities.includes("typed-raise-menus/1"),
    "this verified solver does not support typed raise menus");
  if(workbenchFlop) requireThat(checked.street==="flop" && maxMemoryBytes!==null &&
    engine.capabilities.includes("factored-flop-review-tsv/1") &&
    Number(checked.args.at(-2))<=400,"guarded workbench flop requires the factored CPU engine and at most 400 rounds");
  const mode=workbenchFlop ? "flop-factored" : checked.street==="river" ? "river-cpu-review" : checked.street==="turn" && maxMemoryBytes!==null &&
    engine.capabilities.includes("alternating-turn-tsv/2") ? "turn-alternating-review" : checked.street;
  const framed=engine.capabilities.includes("guarded-job-stdin/1") && maxMemoryBytes!==null;
  if(!framed) requireThat(checked.args.every(a=>a.length<=4096),"this verified engine needs framed stdin for wide ranges");
  const frame=framed?["riverline-guarded-job/1",mode,...checked.args,""].join("\n"):null;
  if(framed) requireThat(Buffer.byteLength(frame,"ascii")<=frameCap,"native frame exceeds limit");
  const processArgs=framed?[...guard,"guarded-job-stdin"]:[...guard,mode,...checked.args];
  const {stdout:bytes,stderr}=await runNative(engine.path,processArgs,
    {windowsHide:true,shell:false,encoding:"buffer",maxBuffer:resultLimit(checked),timeout:remaining(),signal},onProgress,frame);
  remaining();
  if(maxMemoryBytes!==null) requireThat(stderr.toString("utf8").split(/\r?\n/,1)[0]===
    "memory-limit\t"+maxMemoryBytes,"native memory ceiling not verified");
  const audit=verifySnapshot(bytes,checked);
  const identity={jobId:checked.jobId,attempt:checked.attempt,specHash:checked.specHash,street:checked.street};
  const archive=Buffer.from(JSON.stringify({protocol,identity,sourceCommit:engine.sourceCommit,
    engineSha256:engine.sha256,maxMemoryBytes,timeoutMs,sourceInputHash,snapshotSha256:digest(bytes),audit,snapshot:bytes.toString("base64")}));
  requireThat(archive.length<=archiveLimit(checked),"archive limit exceeded");
  const stage=final+"."+randomUUID()+".pending";
  let staged=false;
  try {
    const fd=openSync(stage,"wx",0o600);
    staged=true;
    try { writeFileSync(fd,archive); fsyncSync(fd); } finally { closeSync(fd); }
    remaining();
    // One synchronous no-replace commit. A cancellation observed before this point never publishes.
    linkSync(stage,final);
    return {...identity,sourceCommit:engine.sourceCommit,engineSha256:engine.sha256,archiveSha256:digest(archive),maxMemoryBytes,timeoutMs,sourceInputHash,...audit};
  } finally {
    if (staged) unlinkSync(stage);
  }
}

export function readIndependentArchive(outputRoot,job) {
  const expected=checkJob(job);
  const file=dest(outputRoot,expected);
  const stat=lstatSync(file);
  requireThat(stat.isFile() && !stat.isSymbolicLink() && stat.size>0 && stat.size<=archiveLimit(expected),"invalid saved archive");
  return readFileSync(file);
}

function requireReceipt(expected,receipt) {
  requireThat(receipt && hex(receipt.archiveSha256) && hex(receipt.engineSha256), "missing trusted receipt");
  for(const field of ["jobId","attempt","specHash","street"]) requireThat(receipt[field]===expected[field],"receipt identity mismatch");
}

export function reopenIndependentAttempt(outputRoot,job,receipt) {
  requireReceipt(checkJob(job),receipt);
  return reopenIndependentArchive(readIndependentArchive(outputRoot,job),job,receipt);
}

export function reopenIndependentArchive(bytes,job,receipt) {
  const expected=checkJob(job);
  requireReceipt(expected,receipt);
  requireThat(Buffer.isBuffer(bytes) && bytes.length>0 && bytes.length<=archiveLimit(expected),"invalid saved archive");
  requireThat(digest(bytes)===receipt.archiveSha256,"archive hash mismatch");
  const a=JSON.parse(bytes);
  requireThat(a.protocol===protocol && receipt.sourceCommit===a.sourceCommit && receipt.engineSha256===a.engineSha256 && (receipt.maxMemoryBytes??null)===(a.maxMemoryBytes??null),"engine or memory ceiling identity mismatch");
  requireThat((receipt.sourceInputHash??null)===(a.sourceInputHash??null) &&
    (receipt.timeoutMs??null)===(a.timeoutMs??null),"product input or time ceiling identity mismatch");
  for(const field of ["jobId","attempt","specHash","street"]) requireThat(a.identity[field]===expected[field],"archive identity mismatch");
  const snapshot=Buffer.from(a.snapshot,"base64");
  requireThat(digest(snapshot)===a.snapshotSha256,"snapshot hash mismatch");
  const audit=verifySnapshot(snapshot,expected);
  requireThat(audit.rounds===a.audit.rounds && audit.halfNashConvCbb===a.audit.halfNashConvCbb
    && audit.rounds===receipt.rounds && audit.halfNashConvCbb===receipt.halfNashConvCbb,"audit mismatch");
  return {snapshot,audit};
}
