import { z } from "zod";
import { handClasses, type RangeWeights } from "../study/domain.ts";
import {
  referenceRun,
  sixGame,
  sixNodes,
  sixSeats,
  type SixAction,
  type SixNodeId,
  type SixPacket,
} from "./sixmax-study-model.ts";
import type { StudioData } from "./studio-session.ts";

// The shipped snapshot is the only trusted version. A self-declared digest
// inside an imported file is never used as proof of origin.
export const sixDigest =
  "3ef2d869437819c370bebe2ea7060f6a85b7e16e07e64855600812eade122404";
export const sixByteLimit = 256 * 1024;
// Rechecked by scripts/audit-sixmax-study.ts with the separate replicate
// output. Largest absolute action change in percentage points, reported
// only for hands with >=64 compatible tickets in BOTH runs and >=10 pp.
export const replicateDigest =
  "4d8fa23cbaa1b3913d18bee82938eb2602640e50c824216cc3fd23c4fcd45eb7";
export const sixSeedAlerts: Record<SixNodeId, Record<string, number>> = {
  "btn-open": { J9s: 84.43, A3o: 45.47 },
  "bb-vs-open": { "72o": 16.43 },
  "btn-vs-three": { A3s: 41.21 },
  "bb-vs-four": {},
  "btn-vs-jam": { AKs: 13.02, TT: 13.78 },
};
const known = new WeakSet<SixPacket>();
const probability = z.number().min(0).max(1);
const vector = z.array(probability).length(169);
const packetSchema = z.strictObject({
  model: z.unknown(),
  run: z.unknown(),
  hands: z.array(z.string()).length(169),
  folds: z.strictObject({ UTG: vector, HJ: vector, CO: vector, SB: vector }),
  nodes: z
    .array(
      z.strictObject({
        id: z.string(),
        actor: z.string(),
        history: z.array(z.string()).max(8),
        actions: z.array(z.string()).min(2).max(3),
        accepted: z
          .array(z.number().int().min(0).max(referenceRun.validationDeals))
          .length(169),
        ownReach: vector,
        policy: z
          .array(z.array(probability).min(2).max(3).nullable())
          .length(169),
      }),
    )
    .length(sixNodes.length),
});
const same = (x: unknown, y: unknown) =>
  JSON.stringify(x) === JSON.stringify(y);
const close = (x: number, y: number) =>
  x === y || Math.abs(x - y) <= 1e-12 * Math.max(Math.abs(x), Math.abs(y));
const hands = handClasses.map((h) => h.label);
function total(values: readonly number[]) {
  return values.reduce((a, b) => a + b, 0);
}
function freeze<T>(o: T): T {
  if (o && typeof o === "object") {
    for (const child of Object.values(o)) freeze(child);
    Object.freeze(o);
  }
  return o;
}

// The preceding own actions are separate from the public-path posterior.
// UTG, HJ and CO always folded here. SB acts only after BTN has opened.
function factors(p: SixPacket, index: number) {
  const perSeat = sixSeats.map(() => new Array<number>(169).fill(1));
  for (const [seat, label] of sixSeats.entries()) {
    if (
      label === "UTG" ||
      label === "HJ" ||
      label === "CO" ||
      (label === "SB" && index > 0)
    )
      perSeat[seat] = p.folds[label];
  }
  for (const prior of p.nodes.slice(0, index)) {
    const row = perSeat[sixSeats.indexOf(prior.actor)];
    const action = prior.actions.length - 1;
    for (let h = 0; h < 169; h++) row[h] *= prior.policy[h]?.[action] ?? 0;
  }
  return perSeat;
}

// Independent weighted seat proposals condition on a valid six-hand deal.
// P(path) = P(no collisions | proposals) * product(mean reach by seat)
//           / P(no collisions | six independent uniform hands).
function statistics(p: SixPacket, index: number) {
  const row = p.nodes[index],
    count = total(row.accepted),
    trials = p.run.validationDeals;
  const perSeat = factors(p, index);
  const scale = perSeat.reduce((product, values, seat) => {
    const combos = values.reduce(
      (s, w, i) => s + w * handClasses[i].combos.length,
      0,
    );
    const left = 52 - 2 * seat;
    return (product * combos) / ((left * (left - 1)) / 2);
  }, 1);
  const rate = count / trials;
  return {
    count,
    trials,
    prior: perSeat[sixSeats.indexOf(row.actor)],
    reach: scale * rate,
    reachSE: scale * Math.sqrt((rate * (1 - rate)) / trials),
  };
}

function check(candidate: unknown): SixPacket {
  if (!packetSchema.safeParse(candidate).success) throw Error("six-schema");
  const p = candidate as SixPacket;
  if (!same(p.model, sixGame) || !same(p.run, referenceRun))
    throw Error("six-model");
  if (!same(p.hands, hands)) throw Error("six-hands");
  for (const [i, node] of p.nodes.entries()) {
    const spec = sixNodes[i];
    if (
      node.id !== spec.id ||
      node.actor !== spec.actor ||
      !same(node.actions, spec.actions) ||
      !same(node.history, spec.history)
    )
      throw Error("six-tree");
    const { prior, reach, count, trials } = statistics(p, i);
    if (count < 2 || count > trials || !(reach > 0 && reach <= 1))
      throw Error("six-coverage");
    for (const [h, policy] of node.policy.entries()) {
      if (
        !close(node.ownReach[h], prior[h]) ||
        (!prior[h] && node.accepted[h]) ||
        (policy === null
          ? prior[h] !== 0
          : !prior[h] ||
            policy.length !== node.actions.length ||
            !close(total(policy), 1))
      )
        throw Error("six-policy");
    }
  }
  return p;
}

export async function loadSixStudy(text: string) {
  if (typeof text !== "string" || text.length > sixByteLimit)
    throw Error("six-size");
  let candidate: unknown;
  try {
    candidate = JSON.parse(text);
  } catch {
    throw Error("six-schema");
  }
  const packet = check(candidate);
  const canonical = JSON.stringify(packet);
  if (text.trim() !== canonical) throw Error("six-integrity");
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonical),
  );
  const digest = Array.from(new Uint8Array(hash), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
  if (digest !== sixDigest) throw Error("six-integrity");
  known.add(packet);
  return freeze(packet);
}

export function exportSixStudy(packet: SixPacket) {
  if (!known.has(packet)) throw Error("six-integrity");
  return JSON.stringify(packet) + "\n";
}

const request = z.strictObject({
  game: z.literal("NLHE"),
  table: z.literal("6max"),
  seats: z.array(z.string()).length(6),
  stackCbb: z.literal(10000),
  smallBlindCbb: z.literal(50),
  bigBlindCbb: z.literal(100),
  rake: z.literal("none"),
  anteCbb: z.literal(0),
  openToCbb: z.literal(250),
  threeToCbb: z.literal(1000),
  fourToCbb: z.literal(2400),
  postflop: z.literal(sixGame.postflop),
  deadCards: z.array(z.string()).length(0),
  actor: z.enum(sixSeats),
  history: z.array(z.string()).max(8),
  actions: z.array(z.string()).max(3),
});
export type SixRequest = z.infer<typeof request>;
export function sixRequest(id: SixNodeId): SixRequest {
  const spec = sixNodes.find((row) => row.id === id);
  if (!spec) throw Error("six-tree");
  return {
    game: "NLHE",
    table: "6max",
    seats: [...sixSeats],
    stackCbb: 10000,
    smallBlindCbb: 50,
    bigBlindCbb: 100,
    rake: "none",
    anteCbb: 0,
    openToCbb: 250,
    threeToCbb: 1000,
    fourToCbb: 2400,
    postflop: sixGame.postflop,
    deadCards: [],
    actor: spec.actor,
    history: [...spec.history],
    actions: [...spec.actions],
  };
}

export function lookupSixStudy(p: SixPacket, query: unknown) {
  if (!known.has(p)) throw Error("six-integrity");
  const q = request.safeParse(query);
  if (!q.success || !same(q.data.seats, sixSeats)) throw Error("six-context");
  const i = p.nodes.findIndex(
    (n) =>
      n.actor === q.data.actor &&
      same(n.history, q.data.history) &&
      same(n.actions, q.data.actions),
  );
  if (i < 0) throw Error("six-tree");
  const node = p.nodes[i];
  const { reach, reachSE, count, trials } = statistics(p, i);
  const own = node.ownReach.map(
    (reach, h) => reach * handClasses[h].combos.length,
  );
  const ownMass = total(own);
  const mixes = node.actions.map((action, j) => {
    const value = (h: number) => node.policy[h]?.[j] ?? 0;
    const frequency =
      node.accepted.reduce((sum, n, h) => sum + n * value(h), 0) / count;
    const variance =
      node.accepted.reduce(
        (sum, n, h) => sum + n * (value(h) - frequency) ** 2,
        0,
      ) /
      (count - 1);
    // Use the same policy with the other five players' factors removed.
    // This is the denominator users can reproduce from their seat export.
    const seatFrequency =
      own.reduce((sum, n, h) => sum + n * value(h), 0) / ownMass;
    return {
      action,
      frequency,
      seatFrequency,
      se: Math.sqrt(variance / count),
    };
  });
  const rows = p.hands.map((hand, h) => {
    const samples = node.accepted[h];
    return {
      hand,
      samples,
      sparse: samples > 0 && samples < 64,
      variationPP: sixSeedAlerts[node.id][hand] ?? null,
      ownReach: node.ownReach[h],
      probability: samples ? samples / count : null,
      policy: samples ? node.policy[h] : null,
    };
  });
  return {
    id: node.id,
    actor: node.actor,
    history: node.history,
    actions: node.actions,
    reach,
    reachSE,
    ownMass,
    count,
    trials,
    mixes,
    rows,
    observed: rows.filter((r) => r.samples > 0).length,
  };
}

// An export is only an actor factor. Keep every suit and never multiply by
// the posterior, which already includes the other five players' blockers.
export function sixActionWeights(
  p: SixPacket,
  query: unknown,
  action: SixAction,
) {
  const view = lookupSixStudy(p, query);
  const index = view.actions.indexOf(action);
  if (index < 0) throw Error("six-tree");
  const weights: RangeWeights = {};
  const node = p.nodes.find((n) => n.id === view.id)!;
  for (const [i, hand] of handClasses.entries()) {
    const own = node.ownReach[i] * (node.policy[i]?.[index] ?? 0);
    if (own > 0) for (const c of hand.combos) weights[c] = own * 10000;
  }
  return weights;
}

export function matchingSixNode(
  line: Pick<StudioData, "pair" | "sizes" | "slot">,
): SixNodeId | undefined {
  if (
    line.pair?.length !== 2 ||
    line.pair[0] !== "BTN" ||
    line.pair[1] !== "BB"
  )
    return;
  const values = { stack: 100, open: 2.5, three: 10, four: 24 };
  for (const key of Object.keys(values) as (keyof typeof values)[]) {
    const value = line.sizes[key];
    if (!/^\d+(?:\.\d{1,2})?$/.test(value) || Number(value) !== values[key])
      return;
  }
  return line.slot === "open"
    ? "btn-open"
    : line.slot === "call" || line.slot === "three"
      ? "bb-vs-open"
      : line.slot === "defend" || line.slot === "four"
        ? "btn-vs-three"
        : line.slot === "last"
          ? "bb-vs-four"
          : undefined;
}
