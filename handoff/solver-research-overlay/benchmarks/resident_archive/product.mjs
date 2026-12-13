// Conformance only. Invoke the unmodified Poker Coach reader on projected blocks.
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
const [product,source]=process.argv.slice(2);
const {readStudyBundlePage}=await import(pathToFileURL(join(product,'runtime/engines/study-bundle-reader.ts')));
const bytes=x=>Buffer.from(JSON.stringify(x));
const ref=b=>({sha256:createHash('sha256').update(b).digest('hex'),bytes:b.length});
const input=JSON.parse(readFileSync(source,'utf8'));
const {game,nodes,tree,origin}=input;
const raw=bytes({...game,tree:ref(bytes(tree))});
const manifest={format:'riverline-hu-study/1',producer:{id:'packed-detail',version:'1'},origin,
 outcome:'complete',game:ref(raw),pageIndex:ref(bytes(nodes.map(n=>n.id))),
 nodeCount:2453916,pageSize:100,metrics:'hu-cbb-current-node/1',producerQuality:null};
const results=[];
for(const [k,n] of nodes.entries()){
 const node=tree[k];
 for(const [player,seat] of n.seats.entries()){
  let passed=0,requiresNullable=0,refused=0;
  const classes=new Map();
  for(const r of seat.rows){
    const [a,x,b,y]=r.combo;
    const hand=b+a+(a===b?'':x===y?'s':'o');
    classes.set(hand,(classes.get(hand)||0)+r.compatibleMass);
  }
  for(let start=0;start<seat.rows.length;start+=100){
    const block=seat.rows.slice(start,start+100);
    const rows=block.map((r,j)=>({index:start+j,combo:r.combo,weight:r.weight,
       compatibleMass:r.compatibleMass,equity:r.equity,ev:r.evBb===null?null:Math.fround(r.evBb*100),
       strategy:r.strategy,actionEv:r.actionEvBb?.map(x=>Math.fround(x*100))??null}));
    const page={schemaVersion:8,path:n.path,player,counts:game.ranges.map(a=>a.length),
       node:{kind:'decision',terminal:false,board:n.board,player:n.actor,actions:n.actions,
             chanceCards:[],invested:n.investedCbb},rows,aggregate:{denominator:seat.denominator,
          frequencies:n.actions.map((action,i)=>({action,frequency:seat.frequencies?.[i]??null})),
          classes:[...classes].sort().map(([hand,w])=>({hand,probability:w/seat.denominator}))}};
    const chunk=bytes(page),entry={node:n.id,player,block:start/100,offset:0,bytes:chunk.length,
          chunk:ref(chunk),pageSha256:ref(chunk).sha256};
    const missing=rows.some(r=>r.ev===null);
    if(missing)requiresNullable++;
    try{
      const read=readStudyBundlePage(manifest,raw,entry,node,chunk);
      if(read.rows.length!==rows.length)throw Error('truncation');
      passed++;
    }catch(e){
      if(!missing||!e.issues?.every(x=>x.path[0]==='rows'&&['ev','equity'].includes(x.path[2])))throw e;
      refused++;
    }
  }
  results.push({key:n.key,player,passed,requiresNullable,refused});
 }
}
console.log(JSON.stringify(results));
