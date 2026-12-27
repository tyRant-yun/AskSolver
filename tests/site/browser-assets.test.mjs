import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { browserAsset, browserFiles, nextBrowserGroups } from "../../scripts/site/browser-assets.mjs";
import { slugs } from "../../scripts/site/guides.mjs";
const sha = b=>createHash("sha256").update(b).digest("hex");
test("All published language routes bind exact immutable CSS/JS bytes (including imports)",()=>{
 const allowed=new Set(browserFiles()), seen=new Set();
 for(const suffix of ["",...slugs])for(const prefix of ["","en/"]){
  const html=readFileSync("site/"+prefix+suffix+"index.html","utf8");
  const tags=[...html.matchAll(/(?:<link rel="stylesheet" href|<script[^>]* src)="([^"]+)"/g)];
  assert(tags.length>0,prefix+suffix);
  for(const [_,url] of tags){
   const name=url.split("/").at(-1);
   assert(allowed.has(name),url+" is not immutable");
   const match=/^[a-z]+\.([a-f0-9]{16})\.(css|js)$/.exec(name);
   assert(match,url);
   assert(sha(readFileSync("site/"+name)).startsWith(match[1]),url);
   seen.add(name);
  }
 }
 for(const name of ["site.js","sandbox.js"]){
   const actual=readFileSync("site/"+browserAsset(name),"utf8");
   assert(actual.includes('from "./'+browserAsset("strategy.js")+'"'));
   assert(!actual.includes('from "./strategy.js"'));
 }
 for(const name of ["site.css","home.css","strategy.css","install.js","site.js","sandbox.js"])assert(seen.has(browserAsset(name)),name);
});
test("An unchanged build retains the previous group; a changed build retains only the old current",()=>{
 const a={one:{file:"a"}}, b={one:{file:"b"}}, c={one:{file:"c"}};
 const first=nextBrowserGroups(null,a);assert.deepEqual(first,{version:1,current:a,previous:null});
 const second=nextBrowserGroups(first,b);assert.deepEqual(second,{version:1,current:b,previous:a});
 assert.deepEqual(nextBrowserGroups(second,b),second);
 assert.deepEqual(nextBrowserGroups(second,c),{version:1,current:c,previous:b});
});
