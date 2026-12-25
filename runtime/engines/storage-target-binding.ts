import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { resolve, relative, isAbsolute } from "node:path";
import { createHash } from "node:crypto";
import { assertStorageVerification, frozenPolicySource, storageTargetExpectation, storageTargetIntent, storageTargetWitness, storageTargetCapability } from "../../contracts/solver/storage-target.ts";
export function frozenSourceDigest(raw:unknown) {
  const source=frozenPolicySource.parse(raw);
  const canonical=JSON.stringify(Object.fromEntries(Object.entries(source).sort(([a],[b])=>a<b?-1:a>b?1:0)));
  return createHash("sha256").update(canonical,"ascii").digest("hex");
}
export function verifyStorageTargetBinding(rawIntent:unknown,rawSource:unknown,rawActual:unknown,
 street:"flop"|"turn"|"river",consumedBytes:number,releaseGate=false) {
  const intent=storageTargetIntent.parse(rawIntent),source=frozenPolicySource.parse(rawSource),actual=storageTargetWitness.parse(rawActual);
  const expected=storageTargetExpectation(intent.profile,source.backend,street);
  if(actual.profile!==intent.profile || actual.mode!==expected.mode || actual.layout!==expected.layout ||
    actual.strategyEncoding!==expected.strategyEncoding||actual.valueCoverage!==expected.valueCoverage ||
    actual.frozenSourceSha256!==frozenSourceDigest(source)||consumedBytes!==source.logicalPolicyBytes ||
    (source.policySha256!==null&&source.policySha256!==actual.physicalPolicySha256))
      throw Error("Storage target identity/profile mismatch");
  assertStorageVerification(intent,actual.verification,releaseGate);
  return actual;
}

export function assertStorageCapability(root:string,raw:unknown,sourceCommit:string,required:readonly string[],buildSha256?:string){
  const cap=storageTargetCapability.parse(raw);
  if(cap.sourceCommit!==sourceCommit||(buildSha256!==undefined&&cap.buildSha256!==buildSha256))throw Error("Storage capability pin mismatch");
  if(required.some(p=>!cap.files.some(f=>f.path===p)))throw Error("Missing storage capability dependency");
  const base=realpathSync(root);
  for(const f of cap.files){
    const file=resolve(base,f.path),rel=relative(base,file);
    if(!rel||isAbsolute(rel)||rel.startsWith("..")||realpathSync(file)!==file||!lstatSync(file).isFile()||
       createHash("sha256").update(readFileSync(file)).digest("hex")!==f.sha256)throw Error("Storage capability dependency mismatch");
  }
  return cap;
}
