import { createHash, randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const maxBytes = 64 * 1024 * 1024;
const digest = /^[a-f0-9]{64}$/;
const allowedFile = /^(?:journal\.jsonl|reference-hu-v1\.json|blobs\/[a-f0-9]{64})$/;
type Entry = {path:string;bytes:number;sha256:string};

function samePath(a:string,b:string) {
  return process.platform==="win32"?a.toLowerCase()===b.toLowerCase():a===b;
}
function plainDirectory(path:string) {
  if (!lstatSync(path).isDirectory() || !samePath(realpathSync(path),resolve(path))) {
    throw Error("Starter directory must not be redirected");
  }
}
function boundedFile(path:string, limit:number) {
  const stat=lstatSync(path);
  if(!stat.isFile() || stat.isSymbolicLink() || stat.size<1 || stat.size>limit ||
      !samePath(realpathSync(path),resolve(path))) throw Error("Invalid starter file");
  const data=readFileSync(path);
  if(data.length!==stat.size) throw Error("Starter file changed");
  return data;
}

/** Install only the synthetic reference into an unoccupied reference slot, never a user study. */
export function installPackagedStarter(source:string, workspace:string): void {
  plainDirectory(source);
  plainDirectory(workspace);
  plainDirectory(join(source,"blobs"));
  const references=join(workspace,"references");
  if(!existsSync(references)) mkdirSync(references);
  plainDirectory(references);
  const target=join(references,"hu-v1");
  if(existsSync(target)) return;
  const m=JSON.parse(boundedFile(join(source,"starter-files.json"),64*1024).toString("utf8")) as {
    schema?:unknown;files?:unknown
  };
  if(m.schema!=="riverline-starter-reference/1" || !Array.isArray(m.files) || m.files.length>256) {
    throw Error("Invalid starter manifest");
  }
  const files=m.files as Entry[];
  const names=new Set<string>();
  let total=0;
  for(const file of files) {
    if(typeof file?.path!=="string" || !allowedFile.test(file.path) || names.has(file.path) ||
       !Number.isSafeInteger(file.bytes) || file.bytes<1 || typeof file.sha256!=="string" ||
       !digest.test(file.sha256) || (file.path.startsWith("blobs/") && file.path.slice(6)!==file.sha256)) {
      throw Error("Invalid starter entry");
    }
    names.add(file.path);
    total+=file.bytes;
  }
  if(total>maxBytes || !names.has("journal.jsonl") || !names.has("reference-hu-v1.json") || names.size<3) {
    throw Error("Incomplete or oversized starter study");
  }
  const stage=join(references,".starter-"+randomUUID());
  mkdirSync(stage);
  mkdirSync(join(stage,"blobs"));
  const created:string[]=[];
  try {
    for(const file of files) {
      const bytes=boundedFile(join(source,file.path),file.bytes);
      if(bytes.length!==file.bytes || createHash("sha256").update(bytes).digest("hex")!==file.sha256) {
        throw Error("Starter file digest mismatch");
      }
      const destination=join(stage,file.path);
      writeFileSync(destination,bytes,{flag:"wx"});
      created.push(destination);
    }
    if(!existsSync(target)) renameSync(stage,target);
  } finally {
    if(existsSync(stage)) {
      for(const f of created) unlinkSync(f);
      rmdirSync(join(stage,"blobs"));
      rmdirSync(stage);
    }
  }
}
