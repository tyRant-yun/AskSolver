import type { CompleteTurnNode } from "../engines/query-session.ts";
import type { PageSelection } from "../engines/turn-page-access.ts";
import { handByCombo } from "../../src/modules/analysis/content.ts";

/** Same compatible-reach denominator and action-major ordering as the legacy reader. */
export function completeNodePage(
  n: CompleteTurnNode,
  version: number,
  s: PageSelection,
) {
  const p = s.player,
    count = n.privateCards[p].length,
    actor = n.player === p;
  if (
    s.indices.some((i) => !Number.isInteger(i) || i < 0 || i >= count) ||
    s.indices.length > 100
  )
    throw Error("VALIDATION_ERROR: page selection exceeds native range");
  const mass = n.compatibleWeights[p].reduce((sum, w) => sum + w, 0);
  const classes = new Map<string, number>();
  for (let i = 0; i < count; i++) {
    const combo = n.privateCards[p][i];
    const hand =
      handByCombo[combo] ?? handByCombo[combo.slice(2) + combo.slice(0, 2)];
    if (!hand) throw Error("ARTIFACT_INCOMPLETE: unknown native combination");
    classes.set(hand, (classes.get(hand) ?? 0) + n.compatibleWeights[p][i]);
  }
  return {
    schemaVersion: version,
    path: n.path,
    player: p,
    counts: [n.privateCards[0].length, n.privateCards[1].length],
    node: {
      kind: n.kind,
      board: n.board,
      terminal: n.terminal,
      player: n.player,
      actions: n.actions,
      chanceCards: n.chanceCards,
      invested: n.invested,
    },
    rows: s.indices.map((i) => ({
      index: i,
      combo: n.privateCards[p][i],
      weight: n.weights[p][i],
      compatibleMass: n.compatibleWeights[p][i],
      equity: n.equity[p][i],
      ev: n.ev[p][i],
      strategy: actor
        ? n.actions.map((_, a) => n.strategy[a * count + i])
        : null,
      actionEv: actor
        ? n.actions.map((_, a) => n.actionEv[a * count + i])
        : null,
    })),
    aggregate: {
      denominator: mass,
      frequencies: n.actions.map((action, a) => ({
        action,
        frequency:
          actor && mass > 0
            ? n.compatibleWeights[p].reduce(
                (sum, w, i) => sum + w * n.strategy[a * count + i],
                0,
              ) / mass
            : null,
      })),
      classes: [...classes]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([hand, w]) => ({
          hand,
          probability: mass > 0 ? w / mass : null,
        })),
    },
  };
}
