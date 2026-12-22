"use strict";

// Exact deal enumeration with a rank-ordered blocker sweep, rather than
// comparing every pair of private holdings for every runout. One worker owns
// one immutable position; there is no solver call or disk access here.
function calculateShowdownEquity({ board, hero, opponent }) {
  // Deck ids are rank*4+suit in rank order 2..A. Poker score is compared
  // lexicographically by category, then by its up-to-five rank tiebreakers.
  const pop = new Uint8Array(8192);
  for (let i = 1; i < pop.length; i++) pop[i] = pop[i >> 1] + (i & 1);
  const rank = new Int32Array(8192);
  for (let i = 1; i < rank.length; i++) rank[i] = 31 - Math.clz32(i);
  const straight = new Uint8Array(8192);
  for (let m = 0; m < 8192; m++) {
    for (let high = 12; high >= 4; high--) {
      const w = 31 << (high - 4);
      if ((m & w) === w) {
        straight[m] = high + 1;
        break;
      }
    }
    if (!straight[m] && (m & 4111) === 4111) straight[m] = 4;
  }
  const byte = (v, shift) => v * 2 ** shift;
  function top(m, n) {
    let out = 0;
    for (let i = 0; i < n; i++) {
      const r = rank[m];
      out += byte(r, 16 - 4 * i);
      m ^= 1 << r;
    }
    return out;
  }
  const suits = new Int32Array(4);
  function score(a, b) {
    const sa = a & 3, sb = b & 3;
    const ma = 1 << (a >> 2), mb = 1 << (b >> 2);
    suits[sa] |= ma;
    suits[sb] |= mb;
    const s0 = suits[0], s1 = suits[1], s2 = suits[2], s3 = suits[3];
    suits[sa] ^= ma;
    suits[sb] ^= mb;
    const any = s0 | s1 | s2 | s3;
    const pair01 = s0 & s1, pair23 = s2 & s3;
    const pair = pair01 | pair23 | ((s0 | s1) & (s2 | s3));
    const trip = (pair01 & (s2 | s3)) | (pair23 & (s0 | s1));
    const quad = pair01 & pair23;
    const flush = pop[s0] >= 5 ? s0 : pop[s1] >= 5 ? s1 : pop[s2] >= 5 ? s2 : pop[s3] >= 5 ? s3 : 0;
    if (flush && straight[flush]) return byte(8, 20) + byte(straight[flush], 16);
    if (quad) return byte(7, 20) + top(quad, 1) + byte(rank[any ^ quad], 12);
    if (trip) {
      const t = rank[trip], others = pair ^ (1 << t);
      if (others) return byte(6, 20) + byte(t, 16) + byte(rank[others], 12);
    }
    if (flush) return byte(5, 20) + top(flush, 5);
    if (straight[any]) return byte(4, 20) + byte(straight[any], 16);
    if (trip) {
      const t = rank[trip], others = any ^ (1 << t), k = rank[others];
      return byte(3, 20) + byte(t, 16) + byte(k, 12) + byte(rank[others ^ (1 << k)], 8);
    }
    if (pair) {
      const h = rank[pair], lo = pair ^ (1 << h);
      if (lo) {
        const l = rank[lo];
        return byte(2, 20) + byte(h, 16) + byte(l, 12) + byte(rank[any ^ (1 << h) ^ (1 << l)], 8);
      }
      return byte(1, 20) + byte(h, 16) + (top(any ^ (1 << h), 3) >> 4);
    }
    return top(any, 5);
  }
  const active = new Uint8Array(52);
  const pairMass = new Float64Array(52 * 52);
  const fullCard = new Float64Array(52);
  let fullTotal = 0;
  for (const [a, b, w] of opponent) {
    fullTotal += w;
    fullCard[a] += w;
    fullCard[b] += w;
    pairMass[a * 52 + b] = pairMass[b * 52 + a] = w;
  }
  const less = new Float64Array(52), tied = new Float64Array(52);
  const numerator = new Float64Array(hero.length);
  const ordered = [];
  const combinations = [];
  for (let c = 0; c < 52; c++) if (!board.includes(c)) combinations.push(c);
  const open = 5 - board.length;
  let runouts = 0;
  function visit(r1, r2 = -1) {
    runouts++;
    suits.fill(0);
    for (const c of board) suits[c & 3] |= 1 << (c >> 2);
    if (r1 >= 0) suits[r1 & 3] |= 1 << (r1 >> 2);
    if (r2 >= 0) suits[r2 & 3] |= 1 << (r2 >> 2);
    if (r1 >= 0) active[r1] = 1;
    if (r2 >= 0) active[r2] = 1;
    ordered.length = 0;
    function mark(list, side) {
      for (let j = 0; j < list.length; j++) {
        const [a,b] = list[j];
        if (active[a] || active[b]) continue;
        const sc = score(a,b);
        ordered.push((sc * 4096) + side + j);
      }
    }
    mark(opponent, 0);
    mark(hero, 2048);
    // Packing with multiplication preserves score order above 32 bits.
    ordered.sort((a,b)=>a-b);
    let lessMass = 0;
    less.fill(0);
    for (let i = 0; i < ordered.length;) {
      const groupScore = Math.floor(ordered[i] / 4096);
      const opStart = i;
      let tiedMass = 0;
      tied.fill(0);
      while (i < ordered.length && Math.floor(ordered[i] / 4096) === groupScore && (ordered[i] & 2048) === 0) {
        const [a,b,w] = opponent[ordered[i++] & 2047];
        tiedMass += w;
        tied[a] += w;
        tied[b] += w;
      }
      while (i < ordered.length && Math.floor(ordered[i] / 4096) === groupScore) {
        const j = ordered[i++] & 2047;
        const [a,b] = hero[j];
        // Identical holdings are tied, counted twice by the two card
        // blockers above. Restore one copy so that holding is fully excluded.
        const tie = tiedMass - tied[a] - tied[b] + pairMass[a * 52 + b];
        numerator[j] += Math.max(0,lessMass - less[a] - less[b]) + 0.5 * Math.max(0,tie);
      }
      lessMass += tiedMass;
      for (let j = opStart; j < i && (ordered[j] & 2048) === 0; j++) {
        const [a,b,w] = opponent[ordered[j] & 2047];
        less[a] += w;
        less[b] += w;
      }
    }
    if (r1 >= 0) active[r1] = 0;
    if (r2 >= 0) active[r2] = 0;
  }
  if (open === 0) visit(-1);
  else for (let a = 0; a < combinations.length; a++) {
    if (open === 1) visit(combinations[a]);
    else for (let b = a + 1; b < combinations.length; b++) visit(combinations[a], combinations[b]);
  }
  const free = 52 - board.length - 4;
  const perPair = open === 0 ? 1 : open === 1 ? free : free * (free - 1) / 2;
  return {
    values: hero.map(([a,b], j) => {
      let mass = fullTotal - fullCard[a] - fullCard[b] + pairMass[a * 52 + b];
      if (mass <= fullTotal * 1e-12) {
        // Avoid assigning a false positive denominator from cancellation, and
        // preserve tiny valid weights without treating them as zero.
        mass = 0;
        for (const [c,d,w] of opponent) if (c!==a && c!==b && d!==a && d!==b) mass+=w;
      }
      // No compatible opposing holdings is unknown, not a 0% equity result.
      return mass > 0 ? Math.min(1, numerator[j] / (mass * perPair)) : null;
    }),
    runouts,
  };
}

module.exports={calculateShowdownEquity};
