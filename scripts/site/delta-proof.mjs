// Verify the authenticated transport already produced by desktop-release.mjs verify-delta.
// No signing, patch creation, full archive decoding or publication occurs in this reader.
import assert from "node:assert/strict";
import { createHash,createPublicKey,verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
export const prefix="AskSolver-desktop-win-x64";
export const deltaManifest="SHA256.delta.txt";
const hex=/^[a-f0-9]{64}$/;
const sha=b=>createHash("sha256").update(b).digest("hex");
export function baseZip(previous,tag,repo){
  assert.equal(previous.tag_name,tag); assert.equal(previous.html_url,repo+"/releases/tag/"+tag);
  assert.equal(previous.draft,false);assert.equal(previous.prerelease,false);
  const entries=previous.assets.filter(a=>a.name===prefix+".zip");assert.equal(entries.length,1);
  const [zip]=entries;assert.equal(zip.state,"uploaded");assert.equal(zip.browser_download_url,repo+"/releases/download/"+tag+"/"+prefix+".zip");
  assert.match(zip.digest,/^sha256:[a-f0-9]{64}$/);return zip.digest.slice(7);
}
export function deltaNames(d) {
  assert.match(d.base,hex);assert.match(d.targetTicketHash,hex);assert.match(d.targetZipHash,hex);assert.notEqual(d.base,d.targetZipHash);
  assert.match(d.targetTag,/^v\d+\.\d+\.\d+$/);
  assert(Number.isSafeInteger(d.targetZipBytes)&&d.targetZipBytes>d.bytes&&d.targetZipBytes<=1800*1024**2);
  assert.match(d.hash,hex);assert.match(d.ticketHash,hex);assert.match(d.baseTag,/^v\d+\.\d+\.\d+$/);
  assert(Number.isSafeInteger(d.bytes)&&d.bytes>0);
  const patch=prefix+".from-"+d.base+".delta";return [patch,patch+".ticket",deltaManifest];
}
export function bindDelta(report,previous,baseTag,repo,ticket,publicPem,targetTicket){
  assert.equal(report.Useful,true);const base=baseZip(previous,baseTag,repo);
  const {Base,Target,Bytes,Hash,Expanded,Name}=report;assert.equal(Base,base);
  assert(Number.isSafeInteger(Expanded)&&Expanded>0&&Expanded<=4*1024**3);
  // Go trust.Ticket.ID() hashes the exact signed ticket wire, NOT the ZIP.
  // Its field 6 is the ZIP byte digest; bind that as a separate identity.
  assert(targetTicket.length>0&&targetTicket.length<=8192);
  const fullFields=targetTicket.toString("ascii").split("\n");
  assert.equal(fullFields.length,10);assert(targetTicket.equals(Buffer.from(fullFields.join("\n"),"ascii")));
  assert.equal(fullFields[0],"asksolver/tyRant-yun/AskSolver/win-x64/desktop/1");
  assert.equal(sha(targetTicket),Target,"Delta target must identify the exact signed full ticket");
  const targetZipBytes=Number(fullFields[4]);assert.equal(String(targetZipBytes),fullFields[4]);
  const d={baseTag,base,targetTicketHash:Target,targetTag:fullFields[2],targetZipHash:fullFields[5],targetZipBytes,bytes:Bytes,hash:Hash,ticketHash:sha(ticket)};
  assert.equal(Name,deltaNames(d)[0]);
  const fields=["asksolver/tyRant-yun/AskSolver/win-x64/desktop/1/delta/1",Base,Target,String(Bytes),Hash,String(Expanded)];
  assert(ticket.length>0&&ticket.length<=8192);
  const signature=ticket.toString("ascii").split("\n").at(-1);
  const sig=Buffer.from(signature,"base64");assert.equal(sig.toString("base64"),signature);
  const body=fields.join("\n");assert(ticket.equals(Buffer.from(body+"\n"+signature,"ascii")));
  assert.match(String(publicPem),/^-----BEGIN PUBLIC KEY-----/);
  const key=createPublicKey(publicPem);
  assert.equal(key.asymmetricKeyType,"rsa");assert(key.asymmetricKeyDetails.modulusLength>=3072 && key.asymmetricKeyDetails.modulusLength<=8192);
  assert(verify("RSA-SHA256",Buffer.from(body),key,sig),"Delta ticket signature does not match release public key");
  const fullSignature=Buffer.from(fullFields[9],"base64");assert.equal(fullSignature.toString("base64"),fullFields[9]);
  assert(verify("RSA-SHA256",Buffer.from(fullFields.slice(0,9).join("\n")),key,fullSignature),"Full ticket signature does not match release public key");
  return d;
}
export function loadDelta(folder,assets,baseTag,repo){
  const json=file=>JSON.parse(readFileSync(join(folder,file),"utf8").replace(/^\uFEFF/,""));
  const report=json("delta-verified.json"),prev=json("previous.json");
  const base=baseZip(prev,baseTag,repo),name=prefix+".from-"+base+".delta.ticket";
  return bindDelta(report,prev,baseTag,repo,readFileSync(join(assets,name)),readFileSync(join(folder,"desktop-public.pem")),readFileSync(join(assets,prefix+".ticket")));
}
