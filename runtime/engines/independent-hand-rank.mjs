// Self-contained five-of-seven evaluator for bounded saved-study review.
// Deck ids are rank-major (2 through A), then c/d/h/s.
function rankFive(cards) {
  const ranks=cards.map(c=>(c>>2)+2).sort((a,b)=>b-a);
  const groups=new Map();
  for(const r of ranks) groups.set(r,(groups.get(r)??0)+1);
  const ordered=[...groups].sort(([a,ac],[b,bc])=>bc-ac||b-a);
  const distinct=groups.size===5;
  const wheel=distinct && ranks.join(",")==="14,5,4,3,2";
  const straight=distinct && (ranks[0]-ranks[4]===4 || wheel);
  const flush=cards.every(c=>(c&3)===(cards[0]&3));
  let category=0, kickers=ranks;
  if(straight && flush) [category,kickers]=[8,[wheel?5:ranks[0]]];
  else if(ordered[0][1]===4) [category,kickers]=[7,ordered.map(a=>a[0])];
  else if(ordered[0][1]===3 && ordered[1][1]===2) [category,kickers]=[6,ordered.map(a=>a[0])];
  else if(flush) category=5;
  else if(straight) [category,kickers]=[4,[wheel?5:ranks[0]]];
  else if(ordered[0][1]===3) [category,kickers]=[3,ordered.map(a=>a[0])];
  else if(ordered[0][1]===2) [category,kickers]=[ordered[1][1]===2?2:1,ordered.map(a=>a[0])];
  for(let i=0;i<5;i++) category=(category<<4)|(kickers[i]??0);
  return category;
}
export function independentRankSeven(cards) {
  let best=0;
  for(let i=0;i<6;i++) for(let j=i+1;j<7;j++) {
    const rank=rankFive(cards.filter((_,k)=>k!==i && k!==j));
    if(rank>best) best=rank;
  }
  return best;
}

// Five-to-seven currently visible cards only. This compares current made-hand
// strength, not future showdown equity or draw realization.
export function independentRankMade(cards) {
  if(cards.length<5||cards.length>7||new Set(cards).size!==cards.length||cards.some(c=>!Number.isInteger(c)||c<0||c>=52))throw Error("Invalid physical cards");
  if(cards.length===5)return rankFive(cards);
  if(cards.length===7)return independentRankSeven(cards);
  let best=0;
  for(let i=0;i<6;i++)best=Math.max(best,rankFive(cards.filter((_,k)=>k!==i)));
  return best;
}