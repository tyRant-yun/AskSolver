"use strict";
const fs=require("node:fs"), path=require("node:path"), {createHash}=require("node:crypto"), a=require("node:assert/strict");
const deck=[..."23456789TJQKA"].flatMap(r=>[..."cdhs"].map(s=>r+s)),ids=new Map(deck.map((card,i)=>[card,i]));
const HEX=/^[0-9a-f]{64}$/;
const fileSpec=(p)=>fs.lstatSync(p,{bigint:true});
const exact=(p,s)=>process.platform==="win32"?p.toLowerCase()===s.toLowerCase():p===s;
const code=(x)=>Object.assign(Error(x),{code:x});
const sint=(x,limit=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>=0&&x<=limit;
const boardMask=board=>board.reduce((m,c)=>{a(ids.has(c));const bit=1n<<BigInt(ids.get(c));a(!(m&bit));return m|bit;},0n);
function file(p,max){
 const s=fileSpec(p);
 a(s.isFile()&&!s.isSymbolicLink()&&s.size>0&&s.size<=BigInt(max)&&exact(fs.realpathSync(p),p));
 return s;
}
function readAt(p,snap,size,start){
 const fd=fs.openSync(p,"r");
 try{
  const b=fs.fstatSync(fd,{bigint:true});
  a(b.size===snap.size&&b.mtimeNs===snap.mtimeNs&&b.ino===snap.ino&&b.dev===snap.dev);
  const x=Buffer.alloc(size);a.equal(fs.readSync(fd,x,0,size,start),size);return x;
 }finally{fs.closeSync(fd);}
}
function digestFile(p,s){
 const h=createHash("sha256"), buf=Buffer.alloc(1024*1024),fd=fs.openSync(p,"r");
 try{
  for(let pos=0,len=0; (len=fs.readSync(fd,buf,0,buf.length,pos))>0;pos+=len)h.update(buf.subarray(0,len));
  const b=fs.fstatSync(fd,{bigint:true});
  a(b.size===s.size&&b.mtimeNs===s.mtimeNs&&b.ino===s.ino&&b.dev===s.dev);
 }finally{fs.closeSync(fd);}
 return h.digest("hex");
}
function createConditionalStudyApi(directory){
 if(!directory || !path.isAbsolute(directory) || !fs.existsSync(path.join(directory,"study.json")))return;
 directory=path.normalize(directory);
 const dir=fileSpec(directory);a(dir.isDirectory()&&!dir.isSymbolicLink()&&exact(fs.realpathSync(directory),directory));
 const name=path.join(directory,"study.json"), stat=file(name,64*1024**2);
 const raw=readAt(name,stat,Number(stat.size),0);
 const x=JSON.parse(raw), identity=createHash("sha256").update(raw).digest("hex"), key="conditional-"+identity;
 a(x.schema==="riverline-conditional-study/1"&&x.board.length===4&&sint(x.potCbb,1e8)&&x.potCbb>0&&sint(x.stackCbb,1e8)&&x.stackCbb>0);
 a(sint(x.rounds,1000000)&&x.rounds>0&&Number.isFinite(x.halfNashConvCbb)&&x.halfNashConvCbb>=0&&sint(x.root));
 a(x.strategy?.file==="strategies.f32le"&&x.strategy.layout==="action-major"&&HEX.test(x.strategy.sha256));
 a(sint(x.strategy.bytes,512*1024**2)&&x.strategy.bytes>0&&x.strategy.bytes%4===0);
 const p=path.join(directory,"strategies.f32le"), bank=file(p,512*1024**2);a.equal(bank.size,BigInt(x.strategy.bytes));
 const startDead=boardMask(x.board);
 const prefix=x.sourceScope==="conditional-turn-and-river-given-original-flop-check-check";
 const initial=x.ranges.map(r=>r.map(c=>c.weight));
 a(x.ranges.every(r=>Array.isArray(r)&&r.some(c=>c.weight>0)));
 a(x.ranges.length===2&&x.ranges.every(r=>Array.isArray(r)&&r.length>0&&r.length<=1326));
 const masks=x.ranges.map(r=>{
  const seen=new Set();return r.map(({hand,weight})=>{
   a(typeof hand==="string"&&hand.length===4&&Number.isFinite(weight)&&weight>=0&&weight<=1);
   const m=boardMask([hand.slice(0,2),hand.slice(2)]);a(!(m&startDead)&&!seen.has(m));seen.add(m);return m;
  });
 });
 a(x.nodes&&typeof x.nodes==="object"&&Object.hasOwn(x.nodes,x.root));
 a(Object.keys(x.nodes).length<=250000);
 let checkedBank=false;
 const entries=[{profile:"solutions",key,label:"GPU 条件转牌 · "+x.rounds+" 轮",board:x.board}];
 const live=(seat,dead)=>masks[seat].flatMap((m,i)=>m&dead?[]:[i]);
 function policy(n,dead){
  const seat=n.actor;
  a(seat===0||seat===1);
  const len=n.actions?.length;a(sint(len,12)&&len>=1);
  const indices=live(seat,dead), out=Array(x.ranges[seat].length);
  if(len===1){for(const i of indices)out[i]=[1];return out;}
  const stride=n.handCount, rootWidth=out.length;
  a(stride===indices.length || stride===rootWidth);
  const off=n.strategyOffsetBytes, bytes=4*stride*len;
  a(sint(off)&&off%4===0&&off+bytes<=x.strategy.bytes);
  if(!checkedBank){a.equal(digestFile(p,bank),x.strategy.sha256);checkedBank=true;}
  const buf=readAt(p,bank,bytes,off);
  for(const [ii,i] of indices.entries()){
   const at=stride===rootWidth?i:ii;
   const y=Array.from({length:len},(_,k)=>buf.readFloatLE((k*stride+at)*4));
   a(y.every(z=>Number.isFinite(z)&&z>=0));
   const sum=y.reduce((s,v)=>s+v,0);
   out[i]=sum>0?y.map(v=>v/sum):y.map(()=>1/len);
  }
  return out;
 }
 const compatible=(seat,i,weights,dead)=>{
  const h=masks[seat][i], op=1-seat;
  if(h&dead)return 0;
  return weights[op].reduce((v,w,j)=>v+((masks[op][j]&(dead|h))?0:w),0);
 };
 const mass=(weights,dead)=>weights[0].reduce((v,w,i)=>v+(w>0?w*compatible(0,i,weights,dead):0),0);
 function movements(n,state){
  if(n.kind==="terminal"){a(n.folder===null||n.folder===0||n.folder===1);return [];}
  a(Array.isArray(n.actions)&&n.actions.length>0);
  const allUnique=new Set();
  if(n.kind==="chance")a(state.board.length===4&&n.actions.length===48&&state.paid[0]===state.paid[1]);
  else a(n.kind==="decision"&&(n.actor===0||n.actor===1)&&n.actions.length<=12);
  return n.actions.map((e,index)=>{
   a(sint(e.child)&&Object.hasOwn(x.nodes,e.child));let to=-1,allIn=false,card=null;
   if(n.kind==="chance"){
    a(e.action==="Deal"&&ids.has(e.card) && !(boardMask([e.card])&state.dead)&&!allUnique.has(e.card));
    allUnique.add(e.card);card=e.card;
   }else{
    const own=state.paid[n.actor],other=state.paid[1-n.actor],facing=other>own;
    a(own<=other);
    if(e.action==="Check"||e.action==="Fold")a(e.toCbb===null&&(e.action==="Fold")===facing);
    else if(e.action==="Call"){a(facing&&(e.toCbb===null||e.toCbb===other));to=other;}
    else {
     a((e.action==="Bet"&&!facing)||(e.action==="Raise"&&facing));
     a(sint(e.toCbb)&&e.toCbb>other&&e.toCbb-own<=state.stack[n.actor]);
     to=e.toCbb;allIn=to-own===state.stack[n.actor];
    }
    const id=e.action+":"+to;a(!allUnique.has(id));allUnique.add(id);
   }
   return {index,action:e.action,card,child:e.child,sizeCbb:to,allIn};
  });
 }
 const actionCode=e=>e.action==="Bet"||e.action==="Raise"?(e.allIn?"AllIn":e.action)+"("+e.sizeCbb+")":e.action;
 function view(id,requested,seat){
  if(id!==key)throw code("UNKNOWN_BOARD");
  if(seat!==null&&seat!==0&&seat!==1)throw code("INVALID_PATH");
  if(requested!==null&&!(typeof requested==="string"&&/^(?:[0-9]{1,2}(?:\.[0-9]{1,2}){0,19})?$/.test(requested)))throw code("INVALID_PATH");
  const trail=requested?requested.split(".").map(Number):[];
  const weights=initial.map(row=>row.slice()),state={board:x.board.slice(),dead:startDead,paid:[0,0],pot:x.potCbb,stack:[x.stackCbb,x.stackCbb]};
  let k=x.root, actionProduct=1, fullProduct=1, priorAction;
  const seen=new Set([k]),steps=[];
  for(const pick of trail){
   const n=x.nodes[k], e=movements(n,state)[pick];
   if(!e||seen.has(e.child))throw code("INVALID_PATH");
   seen.add(e.child);let probability;
   if(n.kind==="chance"){
    const before=mass(weights,state.dead),den=52-state.board.length-4;
    state.board.push(e.card);state.dead|=boardMask([e.card]);state.paid=[0,0];
    probability=before>0?mass(weights,state.dead)/before/den:null;
   }else{
    const actor=n.actor, dist=policy(n,state.dead),parts=[];
    let total=0,post=0;
    for(let i=0;i<weights[actor].length;i++){
     const cost=weights[actor][i],j=dist[i], joint=j&&cost>0?cost*compatible(actor,i,weights,state.dead):0;
     const frequency=j?j[pick]:0;total+=joint;post+=joint*frequency;
     if(joint>0)parts.push({combo:x.ranges[actor][i].hand,reach:joint,frequency});
     weights[actor][i]=cost*frequency;
    }
    probability=total>0?post/total:null;
    priorAction={actor,action:actionCode(e),conditionalProbability:probability,forced:n.actions.length===1,comboContributions:parts.map(r=>({...r,reach:r.reach/total}))};
    if(e.sizeCbb>=0){
     const delta=e.sizeCbb-state.paid[actor];a(delta>=0&&delta<=state.stack[actor]);
     state.paid[actor]=e.sizeCbb;state.stack[actor]-=delta;state.pot+=delta;
    }
    actionProduct=probability===null||actionProduct===null?null:actionProduct*probability;
   }
   fullProduct=probability===null||fullProduct===null?null:fullProduct*probability;
   steps.push({action:e.action,sizeCbb:e.sizeCbb,card:e.card,allIn:e.allIn,forced:n.kind!=="chance"&&n.actions.length===1,conditionalProbability:probability});
   k=e.child;
  }
  const n=x.nodes[k], moves=movements(n,state), shape={sourceKind:"offline-turn-policy/1",kind:n.kind,key,identity,path:trail,defaultPath:[],turnPath:null,publicBoard:state.board,potBb:state.pot/100,stacksBb:state.stack.map(c=>c/100),investedBb:state.paid.map(c=>c/100),steps,actionHistory:{actionProduct,fullProduct,priorAction},nonterminalEv:"NOT_MATERIALIZED",conditionalStudy:{rounds:x.rounds,halfNashConvCbb:x.halfNashConvCbb,rootPotBb:x.potCbb/100,flopPrefix:prefix?"check-check":undefined},fixedOopFirstCheck:false,usedNoSolver:true,readStats:{policyBlockSize:0,verifiedPolicyBlocks:0,totalBlocks:0}};
  const menu=moves.map(e=>({index:e.index,action:actionCode(e),kind:e.action,sizeCbb:e.sizeCbb,card:e.card}));
  if(n.kind!=="decision")return {...shape,menu};
  const actor=n.actor, player=seat??actor, dist=player===actor?policy(n,state.dead):null, totals=Array(moves.length).fill(0),rows=[],lineReachInputs=[];
  let total=0,entryJoint=0,entryOwn=0,currentOwn=0;
  for(const i of live(player,state.dead)){
   const own=weights[player][i],joint=own>0?own*compatible(player,i,weights,state.dead):0, p=dist?.[i]??null;
   if(p)for(let j=0;j<p.length;j++)totals[j]+=joint*p[j];
   total+=joint;
   const entry=initial[player][i], denominator=entry>0?entry*compatible(player,i,initial,state.dead):0;
   entryOwn+=entry;currentOwn+=own;entryJoint+=denominator;
   const combo=x.ranges[player][i].hand;
   if(denominator>0)lineReachInputs.push({combo,denominator,numerator:joint});
   rows.push({combo,hand:"",ownReachWeight:own,compatibleMass:joint,conditionalProbability:null,allocation:p,equity:null,evBb:null,actionEvBb:null,
    conditionalLineReach:denominator>0?joint/denominator:null,
    availability:joint<=0?"unreachable":player===actor?"available":"not-actor"});
  }
  for(const r of rows)if(total>0)r.conditionalProbability=r.compatibleMass/total;
  return {...shape,menu:menu.map((e,i)=>({...e,frequency:dist&&total>0?totals[i]/total:null})),actor,player,rows,lineReachInputs,
    conditionalReachSummary:{ownRetention:entryOwn>0?currentOwn/entryOwn:null,jointGivenBoard:entryJoint>0?total/entryJoint:null},
    reachCombos:rows.filter(r=>r.compatibleMass>0).length};
 }
 return {catalog:()=>({scope:"turn-only",title:"条件转牌＋河牌策略",entries}),view,riverProtocol:()=>null,riverBatchPlan:()=>null,riverRequest:()=>{throw code("RIVER_UNSUPPORTED_GAME");},equity:()=>{throw code("EQUITY_UNAVAILABLE");}};
}
module.exports={createConditionalStudyApi};
