import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { browserAsset, browserFiles, nextBrowserGroups } from "../../scripts/site/browser-assets.mjs";
import { base } from "../../scripts/site/content.mjs";
import { slugs } from "../../scripts/site/guides.mjs";
import { nativeSandboxManifest } from "../../scripts/site/native-sandbox-assets.mjs";
const sha = b=>createHash("sha256").update(b).digest("hex");
function sandboxEntries(html, route, bundle) {
 const root=base+"sandbox-assets/"+bundle.id+"/";
 const css=html.match(/<link rel="stylesheet" href="([^"]+)"/)?.[1];
 const js=html.match(/<script type="module" src="([^"]+)"/)?.[1];
 const samples=html.match(/data-samples="([^"]+)"/)?.[1];
 for(const [url,name] of [[css,bundle.css],[js,bundle.js],[samples,"samples/"]])
  assert.equal(new URL(url,route).href,root+name);
}
test("All published language routes bind exact immutable CSS/JS bytes (including imports)",()=>{
 const allowed=new Set(browserFiles()), seen=new Set();
 // The sandbox build fingerprints the whole directory. Its manifest verifies every
 // file's SHA-256 and the group ID before we bind both routes to its current entries.
 const bundle=nativeSandboxManifest().current;
 for(const suffix of ["",...slugs])for(const prefix of ["","en/"]){
  const html=readFileSync("site/"+prefix+suffix+"index.html","utf8");
  const tags=[...html.matchAll(/(?:<link rel="stylesheet" href|<script[^>]* src)="([^"]+)"/g)];
  assert(tags.length>0,prefix+suffix);
  const route=base+prefix+suffix;
  if(suffix==="sandbox/"){
   assert.equal(tags.length,2);
   sandboxEntries(html,route,bundle);
   continue;
  }
  for(const [_,url] of tags){
   const name=url.split("/").at(-1);
   assert.equal(new URL(url,route).href,base+name);
   assert(allowed.has(name),url+" is not immutable");
   const match=/^[a-z]+\.([a-f0-9]{16})\.(css|js)$/.exec(name);
   assert(match,url);
   assert(sha(readFileSync("site/"+name)).startsWith(match[1]),url);
   seen.add(name);
  }
 }
 {
   const name="site.js";
   const actual=readFileSync("site/"+browserAsset(name),"utf8");
   assert(actual.includes('from "./'+browserAsset("strategy.js")+'"'));
   assert(!actual.includes('from "./strategy.js"'));
 }
 for(const name of ["site.css","home.css","strategy.css","install.js","site.js"])assert(seen.has(browserAsset(name)),name);
 assert.match(readFileSync("site/"+browserAsset("sandbox.js"),"utf8"),/case=astra&from=archive/);
 assert(!seen.has(browserAsset("sandbox.js")),"Legacy sandbox module cannot replace the native bundle");
});
test("sandbox entries reject misresolved, stale or mixed bundle URLs",()=>{
 const html=readFileSync("site/en/sandbox/index.html","utf8");
 const bundle=nativeSandboxManifest().current;
 for(const stale of [html.replace("../../sandbox-assets/","../sandbox-assets/"),
   html.replace(bundle.js,"assets/stale.js"),html.replace(bundle.css,"assets/stale.css"),
   html.replaceAll(bundle.id,"stale")])
  assert.throws(()=>sandboxEntries(stale,base+"en/sandbox/",bundle),assert.AssertionError);
});
test("An unchanged build retains the previous group; a changed build retains only the old current",()=>{
 const a={one:{file:"a"}}, b={one:{file:"b"}}, c={one:{file:"c"}};
 const first=nextBrowserGroups(null,a);assert.deepEqual(first,{version:1,current:a,previous:null});
 const second=nextBrowserGroups(first,b);assert.deepEqual(second,{version:1,current:b,previous:a});
 assert.deepEqual(nextBrowserGroups(second,b),second);
 assert.deepEqual(nextBrowserGroups(second,c),{version:1,current:c,previous:b});
});
