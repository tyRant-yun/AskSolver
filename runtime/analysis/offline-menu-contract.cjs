"use strict";
const a = require("node:assert/strict");
const deck = [..."23456789TJQKA"].flatMap(rank => [..."cdhs"].map(suit => rank + suit));
const ids = new Map(deck.map((card, id) => [card, id]));
const policyModes = new Set(["coexist", "replace-facing"]);
const SHA = /^[0-9a-f]{64}$/;
const uint = (s, lo, hi) => {
  a(typeof s === "string" && /^(0|[1-9][0-9]{0,9})$/.test(s));
  const n = Number(s);
  a(n >= lo && n <= hi);
  return n;
};
function list(s, parse) {
  if (s === "-") return [];
  const parts = s.split(",");
  a(parts.length <= 8 && new Set(parts).size === parts.length);
  return parts.map(parse);
}
function parseMenu(line) {
  const fields = line.split("/");
  a.equal(fields.length, 5);
  const cap = uint(fields[0], 0, 4);
  return {
    cap,
    bets: fields.slice(1,3).map(s => list(s, value => uint(value, 1, 100000))),
    raises: fields.slice(3,5).map(s => list(s, value => {
      const m = /^(?:@([1-4]):)?(jam|[1-9][0-9]{0,5}x?)$/.exec(value);
      a(m);
      const depth = m[1] ? uint(m[1], 1, cap) : 0;
      const v = m[2];
      if (v === "jam") return { depth, kind:"jam", amount:0 };
      if (v.endsWith("x")) return { depth, kind:"multiple", amount:uint(v.slice(0,-1),10001,100000) };
      return { depth, kind:"fraction", amount:uint(v,1,100000) };
    })),
  };
}
const cardMask = card => {
  a(ids.has(card));
  return 1n << BigInt(ids.get(card));
};
const parseFrame = (lines, board, rules) => {
  a.equal(lines.length, 10);
  a.equal(lines[0],"riverline-flop-capacity/1");
  a.deepEqual(lines[1].split(","), board);
  const [pot, stack, minimum] = lines.slice(2,5).map(s => uint(s,1,100000000));
  a(minimum <= stack);
  const boardMask = board.reduce((m,c)=>m|cardMask(c),0n);
  for (const line of lines.slice(5,7)) {
    const seen = new Set();
    for (const entry of line.split(",")) {
      const m = /^([2-9TJQKA][cdhs])([2-9TJQKA][cdhs]):([0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)$/.exec(entry);
      a(m && m[1] !== m[2] && Number.isFinite(+m[3]) && +m[3] > 0 && +m[3] <= 1);
      const combo = cardMask(m[1]) | cardMask(m[2]);
      a(!(combo&boardMask) && !seen.has(combo));
      seen.add(combo);
    }
  }
  const menus = lines.slice(7).map(parseMenu);
  const allIn = rules ?? { autoSprNumerator:3, autoSprDenominator:2, riverFacing:"replace-facing" };
  a(allIn.autoSprNumerator === 3 && allIn.autoSprDenominator === 2 && policyModes.has(allIn.riverFacing));
  return {pot,stack,minimum,boardMask,menus,allIn};
};
function targetActions(menu, state, roof, pot, minimum, allIn, d) {
  const {seat,paid,checked,raises} = state;
  const other=1-seat, high=paid[other], facing=high>paid[seat];
  const moves = facing ? [["Fold",-1],["Call",high]] : [["Check",-1]];
  if(high >= roof)return moves;
  const matchedPot = pot + 2*high, targets = new Set();
  if((roof-high)*allIn.autoSprDenominator<=allIn.autoSprNumerator*matchedPot)targets.add(roof);
  let options=facing ? (raises<menu.cap?menu.raises[seat]:[]) : menu.bets[seat].map(amount=>({kind:"fraction",amount,depth:0}));
  if(d===5&&facing&&targets.has(roof)&&allIn.riverFacing==="replace-facing")options=[];
  for(const option of options){
    if(option.depth&&option.depth!==raises+1)continue;
    const {kind,amount}=option;
    const to=Math.min(roof,kind==="jam"?roof:kind==="multiple"?Math.floor((high*amount+5000)/10000):high+Math.floor((matchedPot*amount+5000)/10000));
    if(to>high&&(to===roof||to-high>=state.last))targets.add(to);
  }
  return moves.concat([...targets].sort((a,b)=>a-b).map(to=>[facing?"Raise":"Bet",to]));
}
function validateGraph(graph, ranges, frame, decoded) {
  const {pot,stack,minimum,boardMask,menus,allIn} = frame;
  a(graph && Object.keys(graph).length > 0 && Object.keys(graph).length <= 250000);
  a.equal(graph[0]?.kind,"d");
  const start = (child,d,dead,spent) => [child,d,dead,spent,{seat:0,paid:[0,0],checked:false,raises:0,last:minimum}];
  const pending=[start(0,3,boardMask,0)], seen=new Set(), external=new Set(), intervals=[];
  const comboCounts=new Map();
  const count=(dead,seat)=>{
    if(!comboCounts.has(dead))comboCounts.set(dead,ranges.map(r=>r.filter(x=>!(dead&x.m)).length));
    return comboCounts.get(dead)[seat];
  };
  while(pending.length){
    const [i,d,dead,spent,st]=pending.pop();
    const n=graph[i], e=n?.edges;
    a(n && n.d===d && Array.isArray(e) && !seen.has(i));
    seen.add(i);
    for(const x of e)a(x && Number.isSafeInteger(x.ch) && x.ch>i && typeof x.allIn==="boolean" && typeof x.boundary==="boolean");
    if(n.kind==="c"){
      a.equal(n.base,48-d);
      a.equal(e.length,52-d);
      const cards=new Set();
      for(const x of e){
        a(x.action==="Deal" && x.sizeCbb===-1 && !x.allIn && x.boundary===(d===4));
        a(Number.isSafeInteger(x.card)&&x.card>=0&&x.card<52&&!cards.has(x.card));
        const bit=1n<<BigInt(x.card);
        a(!(dead&bit));cards.add(x.card);
        if(d===3){
          a.equal(graph[x.ch]?.kind,spent===stack?"c":"d");
          pending.push(start(x.ch,4,dead|bit,spent));
        }
        else { a(!graph[x.ch]&&!external.has(x.ch)); external.add(x.ch); }
      }
      continue;
    }
    if(n.kind==="f") { a(e.length===0&&!n.policy&&(n.base===0||n.base===1));continue; }
    a.equal(n.kind,"d");
    const {seat,paid,checked,raises}=st, other=1-seat;
    const roof=stack-spent;
    a.equal(n.base,seat);
    a.deepEqual(e.map(x=>[x.action,x.sizeCbb]),targetActions(menus[d-3],st,roof,pot+2*spent,minimum,allIn,d));
    if(e.length>1){
      const p=n.policy, c=count(dead,seat);
      a(p&&SHA.test(p.sha256)&&Number.isSafeInteger(p.at)&&p.at>=0&&p.rows===c&&p.arity===e.length);
      a.equal(p.len,Math.ceil(3*c*(e.length-1)/2));
      a(p.at+p.len<=decoded);
      intervals.push([p.at,p.len]);
    }else a(!n.policy);
    for(const x of e){
      const high=paid[other];
      a(x.card===-1&&!x.boundary&&x.allIn===(x.sizeCbb===roof));
      if(x.action==="Fold"){
        a(graph[x.ch]?.kind==="f"&&graph[x.ch].base===seat);
        a.equal(graph[x.ch].terminal,pot/2+spent+paid[seat]);
        pending.push([x.ch,d,dead,spent,st]);
      }else if(x.action==="Call"||(x.action==="Check"&&checked)){
        a(graph[x.ch]?.kind==="c");
        pending.push(start(x.ch,d,dead,spent+(x.action==="Call"?high:0)));
      }else {
        const linked={seat:other,paid:paid.slice(),checked:x.action==="Check",raises:raises+(x.action==="Raise"?1:0),last:x.action==="Check"?st.last:x.sizeCbb-high};
        if(x.action!=="Check")linked.paid[seat]=x.sizeCbb;
        a(graph[x.ch]?.kind==="d");
        pending.push([x.ch,d,dead,spent,linked]);
      }
    }
  }
  a.equal(seen.size,Object.keys(graph).length);
  let offset=0;
  for(const [at,len] of intervals.sort((a,b)=>a[0]-b[0])){a.equal(at,offset);offset+=len;}
  a.equal(offset,decoded);
}
module.exports={parseFrame,parseMenu,targetActions,validateGraph};
