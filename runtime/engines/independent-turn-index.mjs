import { independentRankSeven } from "./independent-hand-rank.mjs";
import { TextDecoder } from "node:util";

const fail=reason=>{throw Error("INDEPENDENT_TURN_INDEX: "+reason);};
const requireThat=(ok,reason)=>{if(!ok) fail(reason);};
const boundedInt=(s,max)=>{
  requireThat(/^(0|[1-9]\d*)$/.test(s) && Number(s)<=max,"invalid integer");
  return Number(s);
};
const finite=s=>{
  requireThat(/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s) && Number.isFinite(Number(s)),"invalid number");
  return Number(s);
};
const ranks="23456789TJQKA";
const suits="cdhs";
const deckLabel=c=>ranks[c>>2]+suits[c&3];
const card=s=>4*ranks.indexOf(s[0])+suits.indexOf(s[1]);
const seat=s=>boundedInt(s,1);
const streetFor=length=>["flop","turn","river"][length-3];

// Decode the native turn wire format. Verify grammar and topology, not numerical
// correctness of the solver. The caller must authenticate the archive separately.
export function indexIndependentTurn(snapshot, start="turn") {
  requireThat(["flop","turn","river"].includes(start),"unsupported snapshot entry street");
  const flop=start==="flop", limit=flop?250_000:20_000;
  const initialLength=flop?3:start==="turn"?4:5;
  requireThat(Buffer.isBuffer(snapshot) && snapshot.length && snapshot.length<=8*1024*1024,"snapshot size");
  const wire=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(snapshot);
  requireThat(!wire.match(/[^\t\n -~]/) && wire.endsWith("\n"),"wire encoding");
  const lines=wire.slice(0,-1).split("\n");
  let cursor=0;
  const peek=()=>lines[cursor]?.split("\t",1)[0];
  function take(tag,size){
    const f=lines[cursor++]?.split("\t")??[];
    requireThat(f[0]===tag && f.length===size,"invalid "+tag+" record");
    return f;
  }
  const [,version,numRounds]=take(start+"-policy",3);
  requireThat(version===(flop?"1":"2") && boundedInt(numRounds,flop?4_000:20_000)>0,"turn policy version or rounds");
  const [,potField]=take("game",2);
  const pot=boundedInt(potField,1_000_000);
  const startingBoard=Array.from({length:initialLength},()=>boundedInt(take("board",2)[1],51));
  requireThat(new Set(startingBoard).size===startingBoard.length,"duplicate board card");
  const hands=[[],[]], combos=[new Set(),new Set()];
  let prevSeat=0;
  while (peek()==="hand") {
    const [,actor,index,combo,weightStr]=take("hand",5);
    const p=seat(actor), i=boundedInt(index,1325);
    requireThat(p>=prevSeat && i===hands[p].length && /^[2-9TJQKA][cdhs][2-9TJQKA][cdhs]$/.test(combo),"invalid hand row");
    prevSeat=p;
    const cards=[card(combo.slice(0,2)),card(combo.slice(2,4))], weight=finite(weightStr);
    requireThat(cards[0]<cards[1] && !cards.some(c=>startingBoard.includes(c))
      && !combos[p].has(combo) && weight>0 && weight<=1,"illegal hand or weight");
    combos[p].add(combo);
    hands[p].push({combo,cards,weight});
  }
  requireThat(hands.every(h=>h.length>0),"empty range");
  const nodes=[];
  const isIdent=(s,i)=>boundedInt(s,limit-1)===i;
  while (["act","chance","fold","show"].includes(peek())) {
    const i=nodes.length, kind=peek();
    if (kind==="act") {
      const fields=take(kind,flop?3:4), idx=fields[1], street=flop?null:fields[2];
      const actor=seat(fields.at(-1)), actions=[], ids=new Set();
      requireThat(isIdent(idx,i) && (flop || street==="turn" || street==="river"),"invalid decision");
      while(peek()==="action"){
        const [,node,next,label]=take("action",4);
        requireThat(isIdent(node,i) && !ids.has(label) && actions.length<20
          && /^(Check|Fold|Call|(?:Bet|Raise)\([1-9]\d{0,6}\))$/.test(label),"illegal action");
        ids.add(label);
        actions.push({child:boundedInt(next,limit-1),label});
      }
      requireThat(actions.length>0,"missing actions");
      const rows=hands[actor].map((_,j)=>{
        const [,at,h,...ps]=take("policy",3+actions.length);
        requireThat(isIdent(at,i) && boundedInt(h,1325)===j,"wrong strategy row");
        const mix=ps.map(finite);
        requireThat(mix.every(q=>q>=0 && q<=1) && Math.abs(mix.reduce((a,b)=>a+b,0)-1)<1e-9,"invalid strategy probabilities");
        return mix;
      });
      nodes.push({kind,street,actor,actions,rows});
    } else if (kind==="chance") {
      const fields=take(kind,flop?3:2);
      requireThat(isIdent(fields[1],i),"invalid chance node");
      const denom=flop?boundedInt(fields[2],45):44;
      const deals=new Map();
      while(peek()==="deal") {
        const [,idx,label,child]=take("deal",4), c=boundedInt(label,51);
        requireThat(isIdent(idx,i) && !deals.has(c) && deals.size<49,"invalid public deal");
        deals.set(c,boundedInt(child,limit-1));
      }
      nodes.push({kind,deals,denom});
    } else {
      const fields=take(kind,flop && kind==="show"?8:4);
      const amount=finite(flop && kind==="show"?fields[2]:fields[3]);
      requireThat(isIdent(fields[1],i) && amount>=0 && amount<=1_500_000,"invalid terminal");
      nodes.push(kind==="fold"?{kind,folder:seat(fields[2]),amount}:
        {kind,terminalBoard:flop?fields.slice(3).map(c=>boundedInt(c,51)):null,
          card:flop?null:boundedInt(fields[2],51),amount});
    }
  }
  const values=take("values",6).slice(1).map(finite);
  requireThat(cursor===lines.length && values[4]>=-1e-9 && nodes.length>0 &&
    nodes[0].kind==="act" && (flop || nodes[0].street===start) && nodes[0].actor===0,"snapshot boundary");
  // All children point forward, with unique ownership and exact public card sets.
  const parents=new Array(nodes.length);
  parents[0]={board:startingBoard,depth:0};
  for (let i=0;i<nodes.length;i++) {
    const n=nodes[i], parent=parents[i];
    requireThat(parent,"unreachable node");
    const publicCards=parent.board;
    const connect=(child,board)=>{
      requireThat(child>i && child<nodes.length && !parents[child],"invalid child ownership");
      requireThat(parent.depth<64,"snapshot depth limit");
      parents[child]={board,depth:parent.depth+1};
    };
    if (n.kind==="act") {
      const street=streetFor(publicCards.length);
      requireThat(flop || n.street===street,"decision street mismatch");
      n.street=street;
      n.actions.forEach(a=>connect(a.child,publicCards));
    } else if(n.kind==="chance") {
      requireThat(publicCards.length<5 && n.denom===48-publicCards.length &&
        n.deals.size===52-publicCards.length,"invalid public deals: chance denominator or coverage");
      for(const [c,child] of n.deals) {
        requireThat(!publicCards.includes(c),"public deal repeats a board card");
        connect(child,[...publicCards,c]);
      }
    } else if(n.kind==="show") {
      requireThat(publicCards.length===5 && (flop ?
        n.terminalBoard.every((c,j)=>c===publicCards[j]) : n.card===publicCards[4]),"showdown board mismatch");
      n.terminalBoard=publicCards;
    }
  }
  // Forward-only authenticated tree: exact subtree size, not a suffix overestimate.
  const subtree=new Uint32Array(nodes.length);
  for(let i=nodes.length-1;i>=0;i--){
    const n=nodes[i];
    subtree[i]=1+(n.kind==="act"?n.actions.reduce((sum,a)=>sum+subtree[a.child],0):
      n.kind==="chance"?[...n.deals.values()].reduce((sum,c)=>sum+subtree[c],0):0);
  }

  const baseWeights=hands.map(h=>h.map(x=>x.weight));
  function pairMass(factors) {
    const rows=hands.map(h=>h.map(()=>0));
    let total=0;
    for(let i=0;i<hands[0].length;i++) {
      const a=factors[0][i];
      if(a===0) continue;
      const c=hands[0][i].cards;
      for(let j=0;j<hands[1].length;j++) {
        const b=factors[1][j], d=hands[1][j].cards;
        if(b===0 || c[0]===d[0] || c[0]===d[1] || c[1]===d[0] || c[1]===d[1]) continue;
        const mass=a*b;
        requireThat(mass>0,"positive joint reach underflow");
        rows[0][i]+=mass;
        rows[1][j]+=mass;
        total+=mass;
      }
    }
    return {rows,total};
  }
  let rootMass;
  function follow(path, factors) {
    requireThat(Array.isArray(path) && path.length<=64,"invalid public path");
    let id=0, board=startingBoard, sunk=0, chance=1;
    const paid=[0,0];
    for (const token of path) {
      const n=nodes[id];
      if(n.kind==="act") {
        const a=n.actions.findIndex(a=>a.label===token);
        requireThat(a>=0,"illegal action in public path");
        if(factors) {
          const row=factors[n.actor];
          for(let j=0;j<row.length;j++) {
            const prob=n.rows[j][a], updated=row[j]*prob;
            requireThat(row[j]===0 || prob===0 || updated>0,"positive action reach underflow");
            row[j]=updated;
          }
        }
        if(token==="Call") paid[n.actor]=paid[1-n.actor];
        else if(token.startsWith("Bet(") || token.startsWith("Raise(")) {
          const to=Number(token.slice(token.indexOf("(")+1,-1));
          requireThat(to>paid[1-n.actor] && to>paid[n.actor],"invalid investment in action path");
          paid[n.actor]=to;
        }
        id=n.actions[a].child;
      } else if(n.kind==="chance") {
        requireThat(typeof token==="string" && /^[2-9TJQKA][cdhs]$/.test(token),"invalid public card");
        const c=card(token);
        requireThat(n.deals.has(c),"blocked public card");
        if(factors) for(const p of [0,1]) {
          hands[p].forEach((h,j)=>{if(h.cards.includes(c)) factors[p][j]=0;});
        }
        id=n.deals.get(c);
        board=[...board,c]; chance/=n.denom;
        requireThat(paid[0]===paid[1],"unequal investment at deal");
        sunk+=paid[0];
        paid.fill(0);
      } else fail("public path continues past a terminal");
    }
    return {id,board,sunk,paid,chance};
  }

  function lookup(path) {
    const {id,board}=follow(path);
    const n=nodes[id], publicBoard=board.map(deckLabel);
    if(n.kind==="act") return {id,kind:n.kind,board:publicBoard,street:n.street,actor:n.actor,
      actions:n.actions.map(a=>a.label),policy:hands[n.actor].flatMap((h,j)=>
        h.cards.some(c=>board.includes(c))?[]:[{combo:h.combo,probabilities:n.rows[j].slice()}])};
    if(n.kind==="chance") return {id,kind:n.kind,board:publicBoard,cards:[...n.deals.keys()].map(deckLabel)};
    return {id,kind:n.kind,board:publicBoard};
  }
  // Public-line probability under the archived policy, not action EV/equity.
  // Private deals are ordered OOP/IP and must use four distinct hole cards.
  // A given compatible deal sees exactly 44 equiprobable rivers at a turn chance node.
  function getReach(path) {
    const factors=baseWeights.map(a=>a.slice());
    const {id,chance}=follow(path,factors);
    rootMass??=pairMass(baseWeights);
    requireThat(rootMass.total>0,"no compatible root deal");
    const mass=path.length===0?rootMass:pairMass(factors);
    return {id,publicLineProbability:mass.total/rootMass.total*chance,
      seats:hands.map((h,p)=>h.map((hand,j)=>{
        const base=rootMass.rows[p][j], at=mass.rows[p][j];
        return {combo:hand.combo,handLineProbabilityGivenRootCombo:base===0?null:at/base*chance,
          conditionalRangeShare:mass.total===0?null:at/mass.total};
      }))};
  }

  function requireQueryCapacity(id=0) {
    const pairs=hands[0].length*hands[1].length;
    requireThat((subtree[id]+(startingBoard.length===3?990:0))*pairs<=2_000_000,
      "value query exceeds paired work budget");
  }

  // Centered chip EV in cbb, exactly the archive audit convention, not a
  // displayed net-of-node-investment metric. Forced actions use fixed continuation.
  function getValues(path) {
    const factors=baseWeights.map(a=>a.slice());
    const {id,board}=follow(path,factors);
    const n=nodes[id];
    const actions=n.kind==="act"?n.actions:[];
    requireQueryCapacity(id);
    const totals=hands.map((h,p)=>h.map(hand=>({
      combo:hand.combo,mass:0,ev:0,equity:0,actionEv:n.actor===p?actions.map(()=>0):null
    })));
    const ranksBySeat=hands.map(()=>new Map());
    function handRank(p,i,full) {
      const a=Math.min(full[3],full[4]), b=Math.max(full[3],full[4]);
      const key=(i*52+a)*52+b, cache=ranksBySeat[p];
      let value=cache.get(key);
      if(value===undefined){
        value=independentRankSeven([...full,...hands[p][i].cards]);
        cache.set(key,value);
      }
      return value;
    }
    for(let i=0;i<hands[0].length;i++) for(let j=0;j<hands[1].length;j++) {
      const left=factors[0][i], right=factors[1][j];
      if(!left || !right) continue;
      const a=hands[0][i].cards, b=hands[1][j].cards;
      if(a.some(c=>b.includes(c))) continue;
      const mass=left*right;
      requireThat(mass>0,"positive joint reach underflow");
      const blocked=c=>a.includes(c)||b.includes(c);
      const sign=full=>Math.sign(handRank(0,i,full)-handRank(1,j,full));
      function walk(k) {
        const q=nodes[k];
        if(q.kind==="fold") return q.folder===0?-q.amount:q.amount;
        if(q.kind==="show") return q.amount*sign(q.terminalBoard);
        if(q.kind==="chance") {
          let all=0;
          for(const [c,child] of q.deals) if(!blocked(c)) all+=walk(child)/q.denom;
          return all;
        }
        const row=q.rows[q.actor===0?i:j];
        return q.actions.reduce((sum,edge,h)=>sum+(row[h]?row[h]*walk(edge.child):0),0);
      }
      const actionValues=actions.map(x=>walk(x.child));
      const pairValue=actions.length? n.rows[n.actor===0?i:j].reduce((s,q,k)=>s+q*actionValues[k],0):walk(id);
      let showdown=0;
      if(board.length===5) showdown=(1+sign(board))/2;
      else for(let c=0;c<52;c++){
        if(board.includes(c) || blocked(c)) continue;
        if(board.length===4) showdown+=(1+sign([...board,c]))/88;
        else for(let d=c+1;d<52;d++)
          if(!board.includes(d) && !blocked(d)) showdown+=(1+sign([...board,c,d]))/(45*44);
      }
      for(const p of [0,1]) {
        const x=totals[p][p===0?i:j], side=p===0?1:-1;
        x.mass+=mass;
        x.ev+=side*mass*pairValue;
        x.equity+=mass*(p===0?showdown:1-showdown);
        if(x.actionEv) actionValues.forEach((v,k)=>{x.actionEv[k]+=side*mass*v;});
      }
    }
    return {id,seatRows:totals.map(rows=>rows.map(x=>({
      combo:x.combo,compatibleMass:x.mass,
      centeredEvCbb:x.mass?x.ev/x.mass:null,
      checkdownEquity:x.mass?Math.min(1,Math.max(0,x.equity/x.mass)):null,
      actionCenteredEvCbb:x.actionEv?.map(v=>x.mass?v/x.mass:null)??null
    })))};
  }
  // Preserve the workbench's action-major layout, current-node origin, and
  // post-fold refund convention. Zero-filled unreachable rows only satisfy
  // the wire shape; the page projector exposes their values as unavailable.
  function getCompleteNode(path,typedPath) {
    const factors=baseWeights.map(a=>a.slice());
    const {id,board,sunk,paid}=follow(path,factors);
    const n=nodes[id], rows=getValues(path).seatRows;
    const chanceCards=[];
    if(n.kind==="chance") {
      requireThat(n.deals.size*hands[0].length*hands[1].length<=2_000_000,"chance query exceeds paired work budget");
      const total=pairMass(factors).total;
      for(const c of n.deals.keys()) {
        const compatible=factors.map((r,p)=>r.map((w,i)=>hands[p][i].cards.includes(c)?0:w));
        const w=total===0?null:pairMass(compatible).total/total/n.denom;
        chanceCards.push({card:deckLabel(c),probability:w});
      }
    }
    const bias=p=>pot/2+sunk+(n.kind==="fold"?Math.min(...paid):paid[p]);
    return {
      path:typedPath,
      kind:n.kind==="act"?"decision":n.kind==="chance"?"chance":"terminal",
      terminal:n.kind==="show"||n.kind==="fold",
      board:board.map(deckLabel),
      player:n.actor??null,
      actions:n.actions?.map(a=>a.label)??[],
      chanceCards,
      invested:paid.map(v=>v+sunk),
      privateCards:hands.map(h=>h.map(x=>x.combo)),
      weights:factors,
      compatibleWeights:rows.map(a=>a.map(x=>x.compatibleMass)),
      equity:rows.map(a=>a.map(x=>x.checkdownEquity??0)),
      ev:rows.map((a,p)=>a.map(x=>x.centeredEvCbb===null?0:x.centeredEvCbb+bias(p))),
      strategy:n.actions?.flatMap((_,a)=>n.rows.map(r=>r[a]))??[],
      actionEv:n.actions?.flatMap((_,a)=>rows[n.actor].map(r=>{
        const v=r.actionCenteredEvCbb[a];
        return v===null?0:v+bias(n.actor);
      }))??[],
    };
  }

  return {pot,nodeCount:nodes.length,lookup,getReach,getValues,getCompleteNode,requireQueryCapacity};
}
