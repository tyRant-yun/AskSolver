// Source-generated Vite assets, shared by the Chinese and English routes.
// Retain one previous complete bundle (including exact fixed data) for cached HTML.
import assert from "node:assert/strict";
import {existsSync,readFileSync,writeFileSync,readdirSync,mkdirSync,unlinkSync,rmdirSync} from "node:fs";
import {resolve,relative,dirname} from "node:path";
import {createHash} from "node:crypto";
const root=resolve("site/sandbox-assets"), manifestPath=resolve("scripts/site/native-sandbox-assets.json");
const sha=bytes=>createHash("sha256").update(bytes).digest("hex");
const safe=/^(?:assets|samples)\/[a-zA-Z0-9_-]+(?:\.input)?\.(?:js|css|json|svg|png|woff2)$/;
const folder=/^[a-f0-9]{16}$/;
function records(dir, staging=false){return readdirSync(dir,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>relative(dir,resolve(e.parentPath,e.name)).replaceAll("\\","/")).filter(n=>!staging||n!=="index.html").sort().map(n=>{assert(safe.test(n),"Unexpected sandbox asset: "+n);return n;}).sort().map(n=>({name:n,sha256:sha(readFileSync(resolve(dir,n)))}));}
const digest=files=>sha(JSON.stringify(files)).slice(0,16);
const read=()=>existsSync(manifestPath)?JSON.parse(readFileSync(manifestPath,"utf8")):null;
function validate(group){
 assert(group&&folder.test(group.id)); assert(Array.isArray(group.files)&&group.files.length>0);
 assert(group.files.every(f=>safe.test(f.name)&&/^[a-f0-9]{64}$/.test(f.sha256)));
 assert.equal(digest(group.files),group.id);
 assert.deepEqual(records(resolve(root,group.id)),group.files);
 assert(group.files.some(f=>f.name===group.js)&&group.files.some(f=>f.name===group.css));
}
function validatePublicData(group){
 const dir=resolve(root,group.id);const index=JSON.parse(readFileSync(resolve(dir,"samples/index.json"),"utf8"));
 const expected=new Map([["samples/index.json",null]]);
 for(const[id,c]of Object.entries(index.cases)){
   assert(/^[a-z0-9-]+$/.test(id));expected.set("samples/"+id+".input.json",null);
   for(const[key,record]of Object.entries(c.paths)){assert(/^[a-z0-9-]+$/.test(key));const part=record.file??key;assert(/^[a-z0-9-]+$/.test(part));expected.set("samples/"+id+"-"+part+".json",record.sha256);}
 }
 const actual=group.files.filter(f=>f.name.startsWith("samples/"));assert.equal(actual.length,expected.size);
 for(const f of actual){assert(expected.has(f.name),"Uncatalogued public sample");const bytes=readFileSync(resolve(dir,f.name));const hash=sha(bytes);
   if(expected.get(f.name))assert.equal(hash,expected.get(f.name),"Catalog node hash");
 }
}
export function nativeSandboxManifest(){const m=read();assert.equal(m?.version,1);validate(m.current);validatePublicData(m.current);if(m.previous){validate(m.previous);validatePublicData(m.previous);}return m;}
export function nativeSandboxFiles(){const m=nativeSandboxManifest();return [m.current,m.previous].filter(Boolean).flatMap(g=>g.files.map(f=>"sandbox-assets/"+g.id+"/"+f.name));}
export function checkCurrentSourceData(){
 const m=nativeSandboxManifest();
 for(const f of m.current.files.filter(f=>f.name.startsWith("samples/")))assert.equal(sha(readFileSync(resolve("site",f.name))),f.sha256,"Native demo data differs from public catalog: "+f.name);
}
export function syncNativeSandbox(check=false){
 const dir=resolve(".artifacts/react-playground-dist"), html=readFileSync(resolve(dir,"index.html"),"utf8"),files=records(dir,true);
 const js=html.match(/src="\.\/(assets\/[^"]+\.js)"/)?.[1],css=html.match(/href="\.\/(assets\/[^"]+\.css)"/)?.[1];
 assert(js&&css,"Vite bundle entry missing");
 const next={id:digest(files),js,css,files};
 if(check){assert.deepEqual(nativeSandboxManifest().current,next,"Native demo bundle must be rebuilt from changed source");return;}
 const old=read();if(old)nativeSandboxManifest();
 for(const f of files){const dest=resolve(root,next.id,f.name),source=readFileSync(resolve(dir,f.name));mkdirSync(dirname(dest),{recursive:true});if(existsSync(dest))assert(readFileSync(dest).equals(source));else writeFileSync(dest,source);}
 // Retain one generation only within the same public data contract.
 const previous=old?(old.current.id===next.id?old.previous:old.current):null;
 const retired=previous&&!previous.files.some(f=>f.name==="samples/astra-root.json");
 for(const group of [old?.previous,retired?previous:null].filter(g=>g&&g.id!==next.id&&(retired||g.id!==previous?.id))){
   const dir=resolve(root,group.id);
   for(const f of group.files)unlinkSync(resolve(dir,f.name));
   for(const dirName of ["assets","samples"])rmdirSync(resolve(dir,dirName));
   rmdirSync(dir);
 }
 writeFileSync(manifestPath,JSON.stringify({version:1,current:next,previous:retired?null:previous},null,2)+"\n");
 nativeSandboxManifest();
}
if(process.argv[1]&&resolve(process.argv[1])===resolve("scripts/site/native-sandbox-assets.mjs"))syncNativeSandbox(process.argv.includes("--check"));
