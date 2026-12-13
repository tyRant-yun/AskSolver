"use strict";
const {test}=require("node:test"), fs=require("node:fs"), a=require("node:assert/strict");
const {join}=require("node:path"), {tmpdir}=require("node:os");
const {createHash}=require("node:crypto"), {zstdCompressSync,zstdDecompressSync}=require("node:zlib");
const {createDroppedOfflineTurnApi}=require("../../runtime/analysis/offline-turn-source.cjs");
const sha=b=>createHash("sha256").update(b).digest("hex");
const source=process.env.RIVERLINE_MENU_ADAPTER_TEST_SOLUTIONS;
test("authentic archives plus explicit rules: accept verified menu, reject a rehashed forged edge", {skip:!source}, ()=>{
 const p=mkdtemp(), root=join(p,"solutions");
 try{
  fs.mkdirSync(root);
  const legacy=join(root,"legacy"), expanded=join(root,"expanded");
  fs.cpSync(join(source,"gpu-dynamic-224"),legacy,{recursive:true});
  fs.cpSync(join(source,"gpu-expanded-bb-flop50"),expanded,{recursive:true});
  const contract= createDroppedOfflineTurnApi(root);
  a.equal(contract.catalog().entries.length,2);
  const keyFor=d=>"2c7d8h-"+sha(fs.readFileSync(join(d,"manifest.json")));
  const rootActions=(api,k)=>api.view(k,null,null).menu.map(x=>x.sizeCbb);
  const opens=[-1,660,1000,1500];
  a.deepEqual(rootActions(contract,keyFor(legacy)),[-1,660,1500]);
  a.deepEqual(rootActions(contract,keyFor(expanded)),opens);
  const legacyKey=keyFor(legacy);
  a.equal(contract.riverProtocol(legacyKey,"2.1.39.1.1.35",legacyKey.slice(7)),"river-local-request/2");
  const expandedKey=keyFor(expanded);
  a.equal(contract.riverProtocol(expandedKey,"2.1.40.0.0.35",expandedKey.slice(7)),null);
  const rulePath=join(expanded,"manifest.json"), m=JSON.parse(fs.readFileSync(rulePath));
  m.source.actionProfile="explicit-postflop-menu/1";
  delete m.source.rule;
  m.source.treeRules={schema:"nlhe-hu-centibb/1",autoSprNumerator:3,autoSprDenominator:2,riverFacing:"coexist"};
  fs.writeFileSync(rulePath,JSON.stringify(m));
  const newest=keyFor(expanded), next=createDroppedOfflineTurnApi(root);
  a.deepEqual(rootActions(next,newest),opens);
  a.equal(next.riverProtocol(newest,"2.1.40.0.0.35",newest.slice(7)),null);
  const nav=join(expanded,m.archive.nav.path);
  const G=JSON.parse(zstdDecompressSync(fs.readFileSync(nav)));
  G[0].edges.find(x=>x.sizeCbb===1000).sizeCbb=999;
  const raw=Buffer.from(JSON.stringify(G)), compressed=zstdCompressSync(raw);
  Object.assign(m.archive.nav,{bytes:compressed.length,decoded:raw.length,sha256:sha(compressed),decodedSha256:sha(raw)});
  fs.writeFileSync(nav,compressed);
  fs.writeFileSync(rulePath,JSON.stringify(m));
  a.throws(()=>rootActions(createDroppedOfflineTurnApi(root),keyFor(expanded)));
 }finally{fs.rmSync(p,{recursive:true,force:true});}
});
function mkdtemp(){return fs.mkdtempSync(join(tmpdir(),"riverline-explicit-menu-test-"));}
