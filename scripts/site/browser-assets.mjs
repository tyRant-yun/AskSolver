import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";

const SITE = new URL("../../site/", import.meta.url);
const MANIFEST = new URL("./browser-assets.json", import.meta.url);
const names = ["strategy.js", "strategy.css", "home.css", "site.css", "install.js", "site.js", "sandbox.js"];
const dependent = new Set(["site.js", "sandbox.js"]);
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const pathFor = name => new URL(name, SITE);
function artifact(name, bytes) {
  const sha256 = hash(bytes), dot = name.lastIndexOf(".");
  return { file: name.slice(0,dot)+"."+sha256.slice(0,16)+name.slice(dot), sha256, bytes: bytes.length };
}
const content = new Map(), current = {};
for (const name of names) {
  let code = readFileSync(pathFor(name),"utf8").replaceAll("\r\n","\n");
  if (dependent.has(name)) {
    const imports = [...code.matchAll(/from ["']\.\/strategy\.js["']/g)];
    assert.equal(imports.length,1,"Review module dependency map for "+name);
    code=code.replace(imports[0][0], 'from "./'+current["strategy.js"].file+'"');
  }
  // Any additional relative module import must be explicitly fingerprinted.
  for (const match of code.matchAll(/(?:from\s*|import\s*(?:\(\s*)?)["']\.\/([^"']+)["']/g))
    assert(dependent.has(name)&&match[1]===current["strategy.js"].file,"Untracked browser dependency "+match[1]);
  const bytes = Buffer.from(code,"utf8");
  current[name]=artifact(name,bytes);content.set(current[name].file,bytes);
}
export const browserAsset = name => {
  assert(Object.hasOwn(current,name),"Unknown public browser asset "+name);
  return current[name].file;
};
function checkGroup(group) {
  assert(group && JSON.stringify(Object.keys(group).sort())===JSON.stringify([...names].sort()),"Incomplete browser asset group");
  for (const [name, record] of Object.entries(group)) {
    assert(record && /^[a-f0-9]{64}$/.test(record.sha256) && Number.isSafeInteger(record.bytes) && record.bytes>0,"Invalid browser asset proof");
    const dot=name.lastIndexOf(".");
    assert.equal(record.file,name.slice(0,dot)+"."+record.sha256.slice(0,16)+name.slice(dot));
    const bytes=readFileSync(pathFor(record.file));
    assert.equal(bytes.length,record.bytes,"Browser asset byte count");
    assert.equal(hash(bytes),record.sha256,"Immutable browser asset digest");
  }
}
function load() {return existsSync(MANIFEST)?JSON.parse(readFileSync(MANIFEST,"utf8")):null;}
const files = group => group ? Object.values(group).map(x=>x.file) : [];
export function browserFiles() {
  const manifest=load();assert.equal(manifest?.version,1);
  assert.deepEqual(manifest.current,current,"Stale browser asset manifest");
  checkGroup(manifest.current);
  if(manifest.previous!==null){checkGroup(manifest.previous);assert.notDeepEqual(manifest.previous,manifest.current);}
  return [...new Set([...files(current),...files(manifest.previous)])];
}
export function nextBrowserGroups(existing, next) {
  const same=existing&&JSON.stringify(existing.current)===JSON.stringify(next);
  return {version:1,current:next,previous:existing?(same?existing.previous:existing.current):null};
}
export function syncBrowserAssets(check) {
  if(check){browserFiles();return;}
  const existing=load();
  if(existing){
    assert.equal(existing.version,1);checkGroup(existing.current);
    if(existing.previous!==null) checkGroup(existing.previous);
  }
  // Retain exactly one predecessor so cached old HTML has a valid immutable URL.
  const next=nextBrowserGroups(existing,current),previous=next.previous;
  for(const [name,bytes] of content){
    const dest=pathFor(name);
    if(existsSync(dest))assert(bytes.equals(readFileSync(dest)),"Refuse to overwrite a content-addressed asset");
    else writeFileSync(dest,bytes);
  }
  const keep=new Set([...files(current),...files(previous)]);
  for(const name of new Set([...files(existing?.current),...files(existing?.previous)]))
    if(!keep.has(name))unlinkSync(pathFor(name)); // only verified names from the previous manifest
  writeFileSync(MANIFEST,JSON.stringify(next,null,2)+"\n");
  browserFiles();
}
