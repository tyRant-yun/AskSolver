// Project only the fixed HU flop and turn. Never publish a raw archive or a river.
// node --import tsx scripts/site/export-sandbox.mts DEDICATED_FRAMES [--write]
// Each receipt contains node, verified ledger, two seat reports (rows), or chance cards.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { handClasses } from "../../src/modules/study/domain.ts";
import { groupPhysicalComboSlots } from "../../src/modules/analysis/combo-slot-matrix.ts";
import { comboKey } from "../../src/modules/analysis/workbench-data.ts";
import { actionDisplayOrder } from "../../src/modules/analysis/action-colors.ts";
import { frozenAstraSource } from "./astra-source.mjs";

const [src, mode, extra] = process.argv.slice(2);
assert(
  src && !extra && (!mode || mode === "--write"),
  "Expected a dedicated receipt directory and optional --write",
);
const root = resolve("site/samples");
const sha = (b: Buffer | string) =>
  createHash("sha256").update(b).digest("hex");
const input = (...names: string[]) =>
  readFileSync(join(src, ...names), "utf8").replaceAll("\r\n", "\n");
const read = (...names: string[]) => JSON.parse(input(...names));
const out = new Map<string, string>();
function emit(name: string, data: unknown, pretty = false) {
  assert(/^[a-z0-9.-]+$/.test(name) && !out.has(name));
  const text = JSON.stringify(data, null, pretty ? 2 : undefined) + "\n";
  assert(
    !/(?:[a-z]:[\\/]|file:|https?:|<|\\u00|token|session|\.rls\b)/i.test(
      text.replaceAll(source, ""),
    ),
    name,
  );
  out.set(name, text);
  return sha(text);
}

// This is the same 169-class vocabulary, physical suit grouping and action
// ordering as the workbench. The browser needs no desktop or compute imports.
const hands = Object.fromEntries(
  handClasses.map(({ label, combos }) => [
    label,
    groupPhysicalComboSlots(
      label,
      combos.map((combo) => ({ combo })),
    ).flatMap((group) => group.slots.map((s) => s.combo)),
  ]),
);
const cards = new Map(
  Object.values(hands)
    .flat()
    .map((c) => [comboKey(c), c]),
);
function displayCombo(combo: string) {
  const v = cards.get(comboKey(combo));
  assert(v);
  return v;
}

const product="39be45a82f5452dec4887cdf3a3ff827872a99f3",core="0da8eb11242232ed79079d72a76e907e81355245";
const source="https://github.com/tyRant-yun/AskSolver/blob/main/site/samples/astra.input.json";
const receipts = frozenAstraSource();
const id="astra",board=["Qs","8h","4d"],paths:Record<string,unknown>={};
const packs=new Map<string,Record<string,any>>();
for(const name of readdirSync(src).sort()){
  if(!/^(?:root|[0-9]+(?:-(?:[0-9]+|[2-9TJQKA][cdhs]))*)\.json$/.test(name))continue;
  const receipt=read(name);
  const {node:n,ledger:l,rows,cards:deals}=receipt;
  if(n.kind==="chance" && deals?.every((c:any)=>c.frequencies===null))continue;
  if(n.board.length>4||n.board.length===4&&n.kind==="chance")continue;
  const studyId=receipts.add(name,receipt);
  assert.equal(l.status,"verified");
  assert.equal(n.valueStatus,"ready");
  const {path,board:community,kind,actor,potBb,actions,absoluteReach,ev,eq,frequencies}=n;
  assert.deepEqual(community,[...board,...path.filter((s:unknown)=>typeof s==="string")]);
  assert.equal(name,(path.join("-")||"root")+".json");
  const key=name.slice(0,-5).toLowerCase();
  const file=path.length===0?"root":community.length===3?"flop-"+path[0]:"turn-"+community[3].toLowerCase()+(path[2]==="Ac"?"-"+path.slice(0,2).join("-"):"");
  if(!packs.has(file))packs.set(file,{});
  const {remainingStacksBb,history,callCostBb}=l;
  const moves=l.actions.map(({toBb,addedBb,allIn}:any)=>({toBb:toBb??null,addedBb,allIn}));
  const labels=actions.map((a:string)=>a.replace(/^(bet|raise)-to:(\d+)$/,(_,k,num)=>k+"("+num+")"));
  const entry:any={id,key,path,board:community,kind,actor,potBb,actions,remainingStacksBb,history,callCostBb,moves,order:actionDisplayOrder(labels).map(a=>a.index),
    original:{studyId,absoluteReach,ev,eq,frequencies,rows:rows?.map((rs:any[])=>rs.map(r=>[displayCombo(r.combo),r.reach,r.jointMass,r.eq,r.ev,r.strategy,r.actionEv]))??[]}};
  if(kind==="chance")entry.cards=deals.map(({card,probability,actions,frequencies}:any)=>({card,probability,actions,frequencies}));
  packs.get(file)![key]=entry;
}
receipts.verify();
const studyId=packs.get("root")!.root.original.studyId;
for(const [file,pack] of packs){
  const sha256=emit(id+"-"+file+".json",pack);
  for(const [key,{path}] of Object.entries(pack))paths[key]={file,sha256,path};
}
const planSha256=emit("astra.input.json",{board,potBb:20,effectiveStackBb:90,rounds:448,quality:"not-evaluated",streets:["flop","turn"]});
emit("index.json",{format:2,version:"0.5.3",product,core,weighting:"compatible-joint-reach",row:["combo","reach","jointMass","eq","ev","strategy","actionEv"],hands,matrix:handClasses.map(h=>h.label),
cases:{astra:{source,archiveSha256:studyId,manifestSha256:studyId,planSha256,paths}}},true);
if(mode)mkdirSync(root,{recursive:true});
for(const [name,bytes] of out)if(mode)writeFileSync(join(root,name),bytes);else assert.equal(readFileSync(join(root,name),"utf8"),bytes);
console.log(Object.keys(paths).length,"verified projections",out.size,"files");
