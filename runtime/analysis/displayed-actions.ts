import { z } from "zod";
import { studyCombo, type StudyNode } from "../../contracts/solver/offline-study.ts";
import { comboKey } from "../../src/modules/analysis/workbench-data.ts";

type ShownRow = {
  combo: string;
  compatibleMass: number;
  allocation: (number | null)[] | null;
  evBb: number | null;
  actionEvBb: (number | null)[] | null;
};
type Evaluation = { archiveSha256: string; evaluatorSha256: string };
export const displayedActions = z.strictObject({
  version: z.literal("displayed-actions/1"),
  combo: studyCombo,
  jointMass: z.number().positive(),
  strategy: z.array(z.number().min(0).max(1)),
  ev: z.number(),
  actionEv: z.array(z.number()),
  actions: z.array(z.string()),
  seat: z.union([z.literal(0), z.literal(1)]),
  gameId: z.string(),
  path: z.array(z.union([z.number(), z.string()])),
  board: z.array(z.string()),
  archiveSha256: z.string().length(64),
  evaluatorSha256: z.string().length(64),
});
type RecordRow = Pick<
  z.infer<typeof displayedActions>,
  "combo" | "strategy" | "jointMass" | "ev" | "actionEv"
>;

// An EV-only request must never load a bundle that also computes or reads
// equity. Split off a small, immutable column set when the analysis UI
// already received a validated value report. The opaque key is the actual
// loaded book, so closing/replacing a reader cannot revive these rows.
export type DisplayBasis = {
  combo: string;
  jointMass: number;
  strategy: (number | null)[] | null;
};
export class DisplayedActions {
  private last = new WeakMap<
    object,
    { meta: Omit<z.infer<typeof displayedActions>, keyof RecordRow>; rows: Map<string, RecordRow> }
  >();
  remember(book: object, node: StudyNode, seat: 0 | 1, evaluation: Evaluation, shown: ShownRow[]) {
    if (node.kind !== "decision" || seat !== node.actor) return;
    const rows = new Map<string, RecordRow>();
    const meta = {
      version: "displayed-actions/1" as const,
      seat,
      gameId: node.gameId,
      path: [...node.path],
      actions: [...node.actions],
      board: [...node.board],
      archiveSha256: evaluation.archiveSha256,
      evaluatorSha256: evaluation.evaluatorSha256,
    };
    for (const r of shown) {
      const { combo, compatibleMass, allocation, evBb, actionEvBb } = r;
      if (
        !allocation ||
        !actionEvBb ||
        !compatibleMass ||
        evBb === null ||
        !allocation.every((x): x is number => x !== null) ||
        !actionEvBb.every((x): x is number => x !== null)
      )
        continue;
      rows.set(comboKey(combo), {
        combo,
        jointMass: compatibleMass,
        strategy: [...allocation],
        ev: evBb,
        actionEv: [...actionEvBb],
      });
    }
    // Keep only the most recently displayed acting range, never all studies.
    this.last = new WeakMap();
    this.last.set(book, { meta, rows });
  }
  // A status check may only inspect identity and strategy metadata. It
  // neither materialises values nor returns a row of EV/EQ to the planner.
  matches(book: object, archive: string, node: Pick<StudyNode,"gameId"|"actor"|"board"|"path"|"actions">,
    seat: 0|1, basis: DisplayBasis) {
    const last=this.last.get(book);
    if (!last || node.actor!==seat || last.meta.gameId!==node.gameId ||
      last.meta.archiveSha256!==archive || last.meta.seat!==seat ||
      JSON.stringify(last.meta.path)!==JSON.stringify(node.path) ||
      JSON.stringify(last.meta.board)!==JSON.stringify(node.board) ||
      JSON.stringify(last.meta.actions)!==JSON.stringify(node.actions)) return false;
    const row=last.rows.get(comboKey(basis.combo));
    return !!row && basis.jointMass>0 && row.jointMass===basis.jointMass &&
      row.strategy.length===node.actions.length && !!basis.strategy &&
      row.strategy.length===basis.strategy.length && row.strategy.every((v,i)=>v===basis.strategy![i]);
  }
  get(book: object, archive: string, path: StudyNode["path"], seat: 0 | 1, combo: string) {
    const last = this.last.get(book);
    if (
      !last ||
      last.meta.archiveSha256 !== archive ||
      last.meta.seat !== seat ||
      JSON.stringify(last.meta.path) !== JSON.stringify(path)
    )
      return;
    const row = last.rows.get(comboKey(combo));
    if (!row) return;
    return displayedActions.safeParse({ ...last.meta, ...row }).data;
  }
}
