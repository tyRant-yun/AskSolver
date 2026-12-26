import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {lstatSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from "node:fs";
import {dirname,isAbsolute,join} from "node:path";

const sha=bytes=>createHash("sha256").update(bytes).digest("hex");
const json=file=>JSON.parse(readFileSync(file,"utf8"));
const check=(ok,what)=>{if(!ok)throw Error("Policy payload: "+what);};

// Trust comes from an independently supplied manifest digest and this checkout's
// contracts. Copy only the inventoried CPU subset, never execute from the source.
export function stagePolicy(root,out,payload,expected) {
  check(isAbsolute(payload)&&/^[0-9a-f]{64}$/.test(expected),"absolute path and reviewed Compact SHA-256 required");
  const git=(...args)=>execFileSync("git",args,{cwd:root,encoding:"utf8"}).trim();
  const cpu=json(join(root,"contracts/solver/compact-worker.json"));
  const study=json(join(root,"contracts/solver/resident-worker.json"));
  const origin=json(join(payload,"dist/build.json"));
  check(origin.dirty===false && /^[0-9a-f]{40}$/.test(origin.productCommit),"clean build identity required");
  git("merge-base","--is-ancestor",origin.productCommit,"HEAD");
  check(git("rev-parse",origin.productCommit+":src")===origin.uiTree &&
    JSON.parse(git("show",origin.productCommit+":package.json")).version===origin.productVersion,"unexpected build identity");

  const manifest=readFileSync(join(payload,"compact/manifest.json"));
  check(sha(manifest)===expected,"Compact manifest mismatch");
  const m=JSON.parse(manifest);
  const cap=m.storageTargets;
  check(m.schema==="riverline-compact-trial/1" && m.sourceCommit===cpu.sourceCommit &&
    m.studySourceCommit===study.mainlineWorkerSource && cap?.sourceCommit===m.sourceCommit &&
    cap.protocol===study.storageTargetProtocol && cap.profiles.includes("policy-lossless-1") &&
    cap.policyEvaluationProtocol==="fixed-policy-hybrid/1","missing pinned CPU Policy capability");
  const bridge=readFileSync(join(payload,"compact-entry.py"));
  const adapter=sha(bridge);
  check(adapter===sha(readFileSync(join(root,"desktop/compact-entry.py"))),"adapter mismatch");

  // Same order and digest framing as desktop/stage-resident.mjs studySources().
  const digest=createHash("sha256"),sources=new Map();
  for(const dir of ["study","cuda/worker"]){
    const path=join(payload,"study-runtime",dir);
    for(const name of readdirSync(path).filter(n=>/^[\w.-]+\.(py|cpp|hpp)$/.test(n)).sort()){
      const key=dir+"/"+name;
      const bytes=readFileSync(join(path,name));
      const hash=sha(bytes);
      digest.update(key+"\0").update(Buffer.from(hash,"hex"));
      sources.set("solver/"+key,hash);
    }
  }
  const studySha256=digest.digest("hex");
  check(studySha256===study.residentEvaluationSourceSha256,"Study source mismatch");
  sources.set("solver/research_lock.py",sha(readFileSync(join(root,"desktop/research_lock.py"))));

  const files=new Set();
  const write=(name,bytes)=>{
    const dest=join(out,name);
    mkdirSync(dirname(dest),{recursive:true});
    writeFileSync(dest,bytes,{flag:"wx"});
  };
  for(const f of m.files){
    const parts=f.path.split("/");
    check(parts.every(n=>/^[A-Za-z0-9_.+-]+$/.test(n)&&n!=="."&&n!=="..") &&
      !files.has(f.path.toLowerCase()),"invalid inventory path");
    files.add(f.path.toLowerCase());
    const src=join(payload,"compact",f.path);
    check(lstatSync(src).isFile(),"expected regular file");
    const bytes=readFileSync(src);
    check(bytes.length===f.bytes&&sha(bytes)===f.sha256,"file mismatch: "+f.path);
    if(f.path.startsWith("solver/") && /\.(py|cpp|hpp)$/.test(f.path))
      check(sources.get(f.path)===f.sha256,"Study subset mismatch: "+f.path);
    write("compact/"+f.path,bytes);
  }
  for(const name of ["compact-cpu.exe","python/python.exe","solver/study/policy_archive.py",
    "solver/study/policy_hybrid.py","solver/study/policy_equity.py","solver/study/stream_eval.py"])
    check(files.has(name),"missing "+name);
  write("compact/manifest.json",manifest);
  write("compact-entry.py",bridge);
  const binding={pin:expected,adapter};
  write("policy-build.json",JSON.stringify({origin,core:m.sourceCommit,studySha256,
    files:files.size,...binding},null,2));
  return binding;
}
