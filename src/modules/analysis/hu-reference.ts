import { allCombos, handClasses } from "../study/domain.ts";
import type {
  HuAction,
  HuDecision,
  HuDepth,
  HuGame,
  HuMove,
  HuSnapshot,
  HuSource,
} from "./hu-reference-types.ts";
import pins from "./hu-data/pins.json" with { type: "json" };

const close = (a: number, b: number) => Math.abs(a - b) <= 1e-8;
const total = (values: number[]) => values.reduce((a, b) => a + b, 0);
export function nodeAt(game: HuGame, path: HuMove[]) {
  return game.nodes.find(
    (n) =>
      n.path.length === path.length && n.path.every((m, i) => m === path[i]),
  );
}
export function huRate(node: HuDecision, a: HuAction) {
  const mass = node.own.map((x, h) => x * handClasses[h].combos.length);
  const selected = total(a.probability.map((v, i) => v * mass[i]));
  return {
    joint: total(a.probability.map((v, i) => v * node.share[i])),
    own: selected / total(mass),
    coverage: selected / allCombos.length,
  };
}
export function validateHuSnapshot(
  file: HuSnapshot,
  model: HuSource,
  depth: HuDepth,
) {
  const check = (ok: boolean) => {
    if (!ok) throw Error("hu-invalid");
  };
  check(
    file.schema === "asksolver.hu-comparison/1" &&
      file.model === model &&
      file.depth === depth,
  );
  check(
    file.hands.length === 169 &&
      handClasses.every((h, i) => file.hands[i] === h.label),
  );
  const prob = (row: number[]) =>
    row.length === 169 &&
    row.every((x) => Number.isFinite(x) && x >= 0 && x <= 1);
  const ev = (row: number[]) =>
    row.length === 169 &&
    row.every((x) => Number.isFinite(x) && Math.abs(x) <= depth);
  check(file.games.length === (model === "published" ? 1 : 3));
  for (const game of file.games) {
    check((game.sizes === null) === (model === "published"));
    check(game.nashConvBb >= 0 && game.revaluedNashConvBb >= 0);
    check(nodeAt(game, [])?.reach === 1);
    for (const node of game.nodes) {
      check(nodeAt(game, node.path) === node);
      check(
        node.reach > 0 &&
          node.reach <= 1 &&
          prob(node.own) &&
          total(node.own) > 0,
      );
      check(prob(node.share) && close(total(node.share), 1));
      check(
        node.actions.length >= 2 &&
          new Set(node.actions.map((a) => a.move)).size === node.actions.length,
      );
      for (const action of node.actions) {
        check(
          prob(action.probability) && ev(action.netBb) && ev(action.revaluedBb),
        );
        check(
          model === "single"
            ? !!action.second && prob(action.second)
            : action.second === undefined,
        );
      }
      for (let h = 0; h < 169; h++) {
        check(close(total(node.actions.map((a) => a.probability[h])), 1));
        if (game.sizes)
          check(close(total(node.actions.map((a) => a.second![h])), 1));
      }
      if (!node.path.length) continue;
      const parent = nodeAt(game, node.path.slice(0, -1));
      const branch = parent?.actions.find((a) => a.move === node.path.at(-1));
      if (!parent || !branch) throw Error("hu-path");
      check(
        Math.abs(
          (huRate(parent, branch).joint * parent.reach) / node.reach - 1,
        ) < 1e-8,
      );
    }
  }
}

// A validated receipt can also seed an editable study. Only the original
// decoded object has that capability, never a copied label or imported JSON.
const accepted = new WeakSet<HuSnapshot>();
export function verifiedHuSnapshot(file: HuSnapshot) {
  return accepted.has(file);
}
function freezeReceipt(value: unknown) {
  if (!value || typeof value !== "object") return;
  for (const child of Object.values(value)) freezeReceipt(child);
  Object.freeze(value);
}

// Only bundled receipts with their own pinned version can enter the viewer.
// No imported JSON, nearest stack, mutable local catalog or network fallback.
export async function decodeHuSnapshot(
  raw: string,
  model: HuSource,
  depth: HuDepth,
) {
  const pin = pins[(model + "-" + depth) as keyof typeof pins];
  if (!pin) throw Error("hu-uncovered");
  const body = raw.replace(/\r?\n$/, "");
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(body),
  );
  const hex = Array.from(new Uint8Array(hash), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
  if (hex !== pin) throw Error("hu-digest");
  const parsed: HuSnapshot = JSON.parse(body);
  validateHuSnapshot(parsed, model, depth);
  freezeReceipt(parsed);
  accepted.add(parsed);
  return parsed;
}
