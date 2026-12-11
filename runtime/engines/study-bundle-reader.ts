// A published row is immutable and authenticated. A whole-bundle importer
// additionally verifies all artifacts and legal public edges before activation.
import { createHash } from "node:crypto";
import {
  parseStudyPage, studyGameSchema, studyManifestSchema, studyPageIndexEntrySchema,
  type StudyManifest,
} from "../../contracts/solver/study-bundle.ts";
const digest=(v:Uint8Array)=>createHash("sha256").update(v).digest("hex");

export function readStudyBundlePage(rawManifest:unknown,gameBytes:Uint8Array,rawEntry:unknown,node:unknown,chunk:Uint8Array){
  const manifest=studyManifestSchema.parse(rawManifest);
  const entry=studyPageIndexEntrySchema.parse(rawEntry);
  if(entry.node>=manifest.nodeCount) throw Error("study node index out of range");
  if(gameBytes.byteLength!==manifest.game.bytes || digest(gameBytes)!==manifest.game.sha256)
    throw Error("study game hash mismatch");
  if(chunk.byteLength!==entry.chunk.bytes || digest(chunk)!==entry.chunk.sha256)
    throw Error("study chunk hash mismatch");
  const bytes=chunk.subarray(entry.offset,entry.offset+entry.bytes);
  if(digest(bytes)!==entry.pageSha256) throw Error("study page hash mismatch");
  const parse=(v:Uint8Array)=>JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(v));
  return parseStudyPage(studyGameSchema.parse(parse(gameBytes)),entry,node,parse(bytes));
}

/** This is reporting metadata, never the host's release-quality decision. */
export function displayStudyProvenance(manifest:StudyManifest){
  return manifest.origin.kind==="external-import" ? "external-unverified" : "local-review-required";
}

/** Small conformance reader. Production should build a streaming/on-disk index
 * from these same authenticated JSONL objects, not map them all into RAM. */
export function readIndexedStudyPage(
  rawManifest:unknown,gameBytes:Uint8Array,treeBytes:Uint8Array,indexBytes:Uint8Array,
  key:{node:number;player:0|1;block:number},chunk:Uint8Array,
){
  const manifest=studyManifestSchema.parse(rawManifest);
  const verified=(bytes:Uint8Array,ref:{sha256:string;bytes:number},label:string)=>{
    if(bytes.byteLength!==ref.bytes||digest(bytes)!==ref.sha256) throw Error("study "+label+" hash mismatch");
    return new TextDecoder("utf-8",{fatal:true}).decode(bytes);
  };
  const game=studyGameSchema.parse(JSON.parse(verified(gameBytes,manifest.game,"game")));
  function lines(value:string){
    if(!value.endsWith("\n")) throw Error("unterminated study JSONL");
    return value.slice(0,-1).split("\n").map(line=>JSON.parse(line));
  }
  // This helper is for conformance fixtures only (not the large-study reader).
  if(treeBytes.byteLength>8*1024*1024||indexBytes.byteLength>8*1024*1024)
    throw Error("use a streaming study index for large catalogs");
  const nodes=lines(verified(treeBytes,game.tree,"tree")).filter(n=>n?.node===key.node);
  const entries=lines(verified(indexBytes,manifest.pageIndex,"index")).map(x=>studyPageIndexEntrySchema.parse(x))
    .filter(x=>x.node===key.node&&x.player===key.player&&x.block===key.block);
  if(nodes.length!==1||entries.length!==1) throw Error("study catalog key missing or duplicated");
  return readStudyBundlePage(manifest,gameBytes,entries[0],nodes[0],chunk);
}
