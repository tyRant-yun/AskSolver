import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { dirname, resolve, isAbsolute } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gameRules } from "../contracts/solver/game-spec.ts";
import { mainlineWorkerSource, residentWorkerSource, residentEvaluationSourceSha256 } from "../contracts/solver/resident-worker-pin.ts";
import { sourceGuide } from "../desktop/source-license.mjs";
import {loadRecoveries,validateRecoveries,verifyRecoveryArtifacts} from "./check-research-recoveries.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const registryFile = "contracts/delivery/capabilities.json";
const historyFile = "contracts/delivery/research-ledger.json";
const read = (p) => JSON.parse(readFileSync(resolve(root, p), "utf8"));
const commit = /^[a-f0-9]{40}$/;
const id = /^[a-z][a-z0-9]+(?:[.-][a-z0-9]+)+$/;
const valid = (ok, msg) => { if (!ok) throw Error(msg); };
const nonempty = (s) => typeof s === "string" && s.trim().length > 0;
function list(xs, label) {
  valid(Array.isArray(xs) && xs.length > 0, label + " must not be empty");
  return xs;
}
function index(rows, label) {
  const ids = new Set();
  for (const row of list(rows, label)) {
    valid(id.test(row.id) && !ids.has(row.id), label + " invalid/duplicate ID: " + row.id);
    ids.add(row.id);
  }
}
function relativePath(path) {
  return nonempty(path) && !path.includes("\\") && !path.includes(":") &&
    !isAbsolute(path) && !path.split("/").some(part => ["", ".", ".."].includes(part));
}
function fileAt(path) {
  return relativePath(path) && statSync(resolve(root, path), { throwIfNoEntry: false })?.isFile();
}

export function loadAudit() {
  return {registry:read(registryFile),ledger:read(historyFile),recoveries:loadRecoveries()};
}
export function livePinEvidence() {
  return {
    cpu: read("contracts/solver/compact-worker.json").sourceCommit,
    resident: read("contracts/solver/resident-worker.json").mainlineWorkerSource,
    cpuGame: gameRules.compact.verifiedWorkerSource,
    residentGame: gameRules.resident.verifiedWorkerSource,
    residentRuntime: mainlineWorkerSource, legacyResident: residentWorkerSource,
    studySource: read("contracts/solver/resident-worker.json").residentEvaluationSourceSha256,
    studyRuntime: residentEvaluationSourceSha256,
  };
}
export function validate({registry,ledger,recoveries=loadRecoveries()}, bindings = livePinEvidence(), fileExists = fileAt, readText = p => readFileSync(resolve(root,p), 'utf8')) {
  validateRecoveries(recoveries);
  valid(registry.schema === "asksolver-capability-registry/1" && ledger.schema === "asksolver-research-ledger/1","unsupported delivery schema");
  valid(commit.test(registry.auditBaseline), "missing audit baseline");
  for (const [key, path, field] of [
    ["cpu","contracts/solver/compact-worker.json","sourceCommit"],
    ["resident","contracts/solver/resident-worker.json","mainlineWorkerSource"],
  ]) {
    const pin = registry.reviewedPins[key];
    valid(pin?.path === path && pin.field === field, key + ": invalid pin authority");
    valid(commit.test(pin.reviewed) && pin.reviewed === bindings[key], key + ": reviewed worker pin drift; review affected claims and tests");
    valid(bindings[key+"Game"] === bindings[key], key + ": advertised game rules and actual worker pin disagree");
  }
  valid(bindings.residentRuntime === bindings.resident, "resident runtime pin disagrees with packaged contract");
  const study = registry.reviewedStudy;
  valid(study?.path === "contracts/solver/resident-worker.json" &&
        study.field === "residentEvaluationSourceSha256", "invalid reviewed Study source authority");
  valid(study.coreCommit === bindings.resident && /^[a-f0-9]{64}$/.test(study.reviewed) &&
        study.reviewed === bindings.studySource && study.reviewed === bindings.studyRuntime &&
        nonempty(study.scope), "reviewed Study source pin drift; review tracked source digest and evidence");
  valid(registry.sharedStudyUses === "resident", "shared Study runtime must follow the pinned resident reader, not the CPU binary");
  valid(commit.test(registry.legacyResident) && registry.legacyResident === bindings.legacyResident, "legacy resident source drift");
  index(registry.capabilities, "capabilities");
  for (const r of registry.capabilities) {
    const fail = (ok, s) => valid(ok, r.id+": "+s);
    fail(["research","unsupported","integrated","released"].includes(r.state), "bad maturity");
    for (const k of ["surface","owner","gap","next"]) fail(nonempty(r[k]), "missing "+k);
    for (const pin of list(r.pins,r.id+".pins")) fail(["cpu","resident","study","legacyResident"].includes(pin),"unknown worker/source: "+pin);
    for (const p of list(r.contracts, r.id+".contracts")) fail(fileExists(p),"missing product contract: "+p);
    for (const p of list(r.requiredTests, r.id+".requiredTests")) {
      fail(relativePath(p) && /(?:test|spec)/i.test(p) && fileExists(p),"missing test entry: "+p);
    }
    for (const e of list(r.evidence,r.id+".evidence"))
      fail(typeof e === "string" && /^https:\/\/github\.com\/tyRant-yun\/AskSolver(?:-Core|-Bot)?\/(?:pull\/[1-9]\d*$|(?:blob|tree)\/[a-f0-9]{40}(?:\/|$)|releases\/tag\/v\d+\.\d+\.\d+$)/.test(e),"use PR, release or immutable source evidence");
    if (r.state === "integrated" || r.state === "released") {
      const a = r.acceptance;
      fail(a && r.evidence.includes(a.evidence) && r.requiredTests.includes(a.test) && nonempty(a.scope) && nonempty(a.anchor), "positive product claim needs scoped acceptance and a named regression");
      fail(readText(a.test).includes(a.anchor), "named acceptance test no longer exists: "+a.test);
    } else fail(!r.acceptance, "research/unsupported entry must not imply accepted delivery");
    if (r.state === "released") {
      fail(/^v\d+\.\d+\.\d+$/.test(r.release?.tag) && commit.test(r.release?.productCommit) && nonempty(r.release?.scope),"release claim needs tag, exact Product commit and scope");
      fail(r.evidence.includes("https://github.com/tyRant-yun/AskSolver/releases/tag/"+r.release.tag), "missing release-specific evidence");
    } else fail(!r.release, "non-released ability cannot advertise a release");
  }
  index(ledger.entries,"research");
  for (const r of ledger.entries) {
    valid(["deferred","partial","covered","compatibility","research","historical","abandoned"].includes(r.disposition), r.id+": bad disposition");
    valid(["AskSolver","AskSolver-Core","AskSolver-Bot"].includes(r.repository),r.id+": unknown repository");
    for (const k of ["owner","decision","next"]) valid(nonempty(r[k]),r.id+": missing "+k);
    const seen = new Set();
    for (const x of list(r.checkpoints,r.id+".checkpoints")) {
      valid(commit.test(x.commit) && relativePath(x.path), r.id+": recovery needs full commit and its file path");
      valid(["main-history","remote-ref","local-object"].includes(x.availability),r.id+": invalid recovery scope");
      if (x.availability==="remote-ref") valid(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(x.remoteBranch||"") && !x.remoteBranch.includes(".."), r.id+": missing/invalid recovery branch");
      const key = x.commit+":"+x.path;
      valid(!seen.has(key),r.id+": duplicate checkpoint"); seen.add(key);
    }
  }
  return {capabilities:registry.capabilities.length,assets:ledger.entries.length};
}

// This optional offline check uses only declared immutable Git objects, not a history scan.
export function checkHistory({registry,ledger}, repositories) {
  let n = 0;
  const git = (r,...argv) => execFileSync("git",["-C",repositories[r],...argv],{encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
  for (const r of ledger.entries) for (const x of r.checkpoints) {
    const ref = x.commit+":"+x.path;
    valid(git(r.repository,"cat-file","-t",ref)==="blob", r.id+": not a recoverable file: "+ref);
    if (x.availability==="main-history") git(r.repository,"merge-base","--is-ancestor",x.commit,"origin/main");
    // Remote tracking refs can be missing in single-branch clones. Object recovery is the offline proof.
    n++;
  }
  for (const pin of [...Object.values(registry.reviewedPins).map(p=>p.reviewed), registry.legacyResident])
    valid(git("AskSolver-Core","cat-file","-t",pin)==="commit", "actual Core source is not recoverable: "+pin);
  for (const r of registry.capabilities.filter(c=>c.release)) valid(git("AskSolver","rev-parse",r.release.tag+"^{commit}")===r.release.productCommit,r.id+": release/tag mismatch");
  return n;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const input=loadAudit(), result=validate(input);
    const recoveries=input.recoveries;
    const argv=process.argv.slice(2);
    if(argv.length===2&&argv[0]==="--recoveries")result.transferProof=verifyRecoveryArtifacts(recoveries,argv[1]);
    else if (argv.length===2 && argv[0]==="--payload") {
      valid(statSync(resolve(argv[1],"gpu/resident-manifest.json"),{throwIfNoEntry:false})?.isFile(),"GPU release candidate has no resident manifest");
      sourceGuide(resolve(argv[1]),root);
      result.payloadPins="matched CPU, shared Study and GPU package; not a run receipt";
    } else if (argv.length===3 && argv[0]==="--history") {
      result.recoverableFiles=checkHistory(input,{"AskSolver":root,"AskSolver-Core":resolve(argv[1]),"AskSolver-Bot":resolve(argv[2])});
    } else if (argv.length===3 && argv[0]==="--changed") {
      for (const sha of argv.slice(1)) valid(commit.test(sha),"--changed requires two full commit SHAs");
      const paths=new Set(execFileSync("git",["-C",root,"diff","--name-only","-z",argv[1],argv[2]],{encoding:"utf8"}).split("\0"));
      result.review=input.registry.capabilities.filter(r=>[...r.contracts,...r.requiredTests,...r.pins.map(k=>input.registry.reviewedPins[k==="study"?"resident":k]?.path)].some(p=>paths.has(p))).map(r=>r.id);
    } else valid(!argv.length,"usage: node scripts/check-capability-ledger.mjs [--payload DIR | --history CORE BOT | --changed BASE_SHA HEAD_SHA | --recoveries DIR]");
    console.log(JSON.stringify(result));
  } catch (error) { console.error(error.message); process.exitCode=1; }
}
