import { z } from "zod";
import {
  canonicalNodeTarget,
  harnessNodeIdentity,
  harnessVersion,
  actionId,
  fraction,
  mass,
} from "./research-harness.ts";
import { studyCombo } from "./solver/offline-study.ts";
import { handClass } from "./research-matrix.ts";
const target = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("combo"), combo: studyCombo }),
  z.strictObject({ kind: z.literal("hand"), hand: handClass }),
]);
export const actionResponseQuery = z.strictObject({
  ...canonicalNodeTarget.shape,
  target,
  action: actionId.refine((a) => /^(?:bet|raise)-to:/.test(a)),
});
const nullableFraction = fraction.nullable();
const category = z.enum(["worse", "tie", "better"]);
const actionMass = z.strictObject({
  action: actionId,
  kind: z.enum(["fold", "call", "raise"]),
  mass,
  shareOfExpectedCompatibleMass: nullableFraction,
  made: z
    .array(
      z.strictObject({
        relation: category,
        mass,
        shareWithinAction: nullableFraction,
      }),
    )
    .length(3),
});
const distribution = z.strictObject({
  expectedCompatibleMass: mass,
  observedCompatibleMass: mass,
  knownResponseMass: mass,
  unknownResponseMass: mass,
  coverage: nullableFraction,
  actions: actionMass.array().min(1).max(256),
});
// Bounded witness for the embedded research workflow. Two physical
// holdings can be contrasted by subtracting their excluded sets. No full
// opponent matrix or alternative path is required in the model request.
const removal = z.strictObject({
  live: z.number().int().positive().max(1326),
  reach: mass.positive(),
  excluded: z.array(z.strictObject({
    combo: studyCombo,
    reach: mass.positive(),
    strategy: fraction.array().min(1).max(12).nullable(),
  })).max(99),
});
export type RemovalProof = z.infer<typeof removal>;
export const actionResponseResult = z
  .strictObject({
    version: z.literal(harnessVersion),
    method: z.literal("fixed-archived-child-response/1"),
    comparison: z.literal("current-made-rank-not-showdown-equity"),
    status: z.enum(["complete-observed", "partial", "unavailable"]),
    query: actionResponseQuery,
    parent: harnessNodeIdentity,
    child: harnessNodeIdentity,
    actionIndex: z.number().int().min(0).max(255),
    coverage: z.strictObject({
      targetPhysical: z.number().int().min(1).max(12),
      targetBoardBlocked: z.number().int().nonnegative(),
      targetArchivedLegal: z.number().int().nonnegative(),
      targetAbsentLegal: z.number().int().nonnegative(),
      opponentArchivedLegal: z.number().int().nonnegative().max(1326),
      opponentAbsentLegal: z.number().int().nonnegative().max(1326),
      compatibleMassReconciled: z.boolean(),
    }),
    hero: z.strictObject({
      ownReach: mass,
      parentCompatibleJointMass: mass,
      actualBetJointMass: mass,
      actualBetFrequency: nullableFraction,
      betActionEvBb: z.number().finite().nullable(),
      checkActionEvBb: z.number().finite().nullable(),
      combos: z
        .array(
          z.strictObject({
            combo: studyCombo,
            reach: mass,
            compatibleOpponentMass: mass,
            observedCompatibleOpponentMass: mass,
            betProbability: nullableFraction,
          }),
        )
        .max(12),
    }),
    removal: removal.optional(),
    actualChildRange: z.strictObject({
      recordedJointMass: mass,
      expectedJointMass: mass,
      recordedFrequencies: fraction.array().nullable(),
    }),
    parentConditional: distribution,
    actualSelectedBet: distribution,
    note: z.string().max(1800),
  })
  .superRefine((r, c) => {
    const same = (a: unknown, b: unknown) =>
      JSON.stringify(a) === JSON.stringify(b);
    const bad = (message: string) => c.addIssue({ code: "custom", message });
    if (
      r.parent.studyId !== r.query.studyId ||
      r.child.studyId !== r.query.studyId ||
      !same(r.parent.path, r.query.path) ||
      r.parent.actor !== r.query.seat ||
      r.parent.seat !== r.query.seat ||
      r.parent.actions[r.actionIndex] !== r.query.action ||
      !same(r.child.path, [...r.query.path, r.actionIndex]) ||
      r.child.actor !== 1 - r.query.seat ||
      r.child.seat !== r.child.actor ||
      r.child.gameId !== r.parent.gameId ||
      r.child.contextId !== r.parent.contextId ||
      !same(r.parent.board, r.child.board) ||
      !same(r.parent.rootBoard, r.child.rootBoard) ||
      r.child.scope !== r.parent.scope ||
      r.child.encoding !== r.parent.encoding ||
      r.child.archiveKind !== r.parent.archiveKind
    )
      bad("parent/derived response identity mismatch");
    const near = (a: number, b: number) =>
      (a === 0) === (b === 0) && Math.abs(a - b) <= Math.max(a, b) * 1e-7;
    if (
      r.coverage.targetPhysical !==
        r.coverage.targetBoardBlocked +
          r.coverage.targetArchivedLegal +
          r.coverage.targetAbsentLegal ||
      r.hero.combos.length !== r.coverage.targetArchivedLegal ||
      new Set(r.hero.combos.map((x) => x.combo)).size !== r.hero.combos.length
    )
      bad("target coverage mismatch");
    if (
      !near(
        r.parentConditional.expectedCompatibleMass,
        r.hero.parentCompatibleJointMass,
      ) ||
      !near(
        r.actualSelectedBet.expectedCompatibleMass,
        r.hero.actualBetJointMass,
      ) ||
      !near(
        r.actualChildRange.recordedJointMass,
        r.actualChildRange.expectedJointMass,
      )
    )
      bad("joint denominator mismatch");
    const ratio = (n: number, d: number, v: number | null) =>
      d === 0 ? v === null : v !== null && near(v, n / d);
    const key = (combo: string) => combo.match(/../g)!.sort().join("");
    const hand = (combo: string) => {
      const [a, b] = combo
        .match(/../g)!
        .sort(
          (a, b) =>
            "AKQJT98765432".indexOf(a[0]) - "AKQJT98765432".indexOf(b[0]),
        );
      return a[0] + b[0] + (a[0] === b[0] ? "" : a[1] === b[1] ? "s" : "o");
    };
    if (
      r.child.actions.some(
        (a) => a !== "fold" && a !== "call" && !a.startsWith("raise-to:"),
      )
    )
      bad("invalid response menu");
    if (
      r.hero.combos.some((x) =>
        r.query.target.kind === "combo"
          ? key(x.combo) !== key(r.query.target.combo)
          : hand(x.combo) !== r.query.target.hand,
      )
    )
      bad("target combo mismatch");
    const board = new Set(r.parent.board),
      suits = [..."cdhs"],
      legalSuits = (rank: string) => suits.filter((s) => !board.has(rank + s));
    if (r.removal) {
      const {live,reach,excluded}=r.removal;
      const hero=r.hero.combos[0];
      const heroCards:string[]=hero?.combo.match(/../g)??[];
      if(r.query.target.kind!=="combo"||!hero||r.status!=="complete-observed"||
        r.child.actions.length>12||live>r.coverage.opponentArchivedLegal||
        live<=excluded.length||new Set(excluded.map(x=>key(x.combo))).size!==excluded.length||
        !near(reach,hero.observedCompatibleOpponentMass+excluded.reduce((s,x)=>s+x.reach,0)))
        bad("unreconciled removal coverage");
      for(const row of excluded) {
        const cards=row.combo.match(/../g)!;
        if(cards[0]===cards[1]||cards.some(x=>board.has(x))||
          !cards.some(x=>heroCards.includes(x))||
          (row.strategy && (row.strategy.length!==r.child.actions.length||
          !near(row.strategy.reduce((s,v)=>s+v,0),1))))
          bad("invalid card removal row");
      }
    }
    let expectedPhysical = 1,
      expectedLegal = 0;
    if (r.query.target.kind === "combo")
      expectedLegal = r.query.target.combo
        .match(/../g)!
        .some((c) => board.has(c))
        ? 0
        : 1;
    else {
      const [a, b, suffix] = r.query.target.hand,
        as = legalSuits(a),
        bs = legalSuits(b),
        sameSuit = as.filter((s) => bs.includes(s)).length;
      expectedPhysical = a === b ? 6 : suffix === "s" ? 4 : 12;
      expectedLegal =
        a === b
          ? (as.length * (as.length - 1)) / 2
          : suffix === "s"
            ? sameSuit
            : as.length * bs.length - sameSuit;
    }
    const remaining = 52 - r.parent.board.length;
    if (
      r.coverage.targetPhysical !== expectedPhysical ||
      r.coverage.targetPhysical - r.coverage.targetBoardBlocked !==
        expectedLegal ||
      r.coverage.opponentArchivedLegal + r.coverage.opponentAbsentLegal !==
        (remaining * (remaining - 1)) / 2 ||
      new Set(r.hero.combos.map((x) => key(x.combo))).size !==
        r.hero.combos.length ||
      r.hero.combos.some((x) => x.combo.match(/../g)!.some((c) => board.has(c)))
    )
      bad("physical board blocker/coverage mismatch");
    const observed = r.hero.combos.reduce(
        (s, x) => s + x.reach * x.observedCompatibleOpponentMass,
        0,
      ),
      observedActual = r.hero.combos.reduce(
        (s, x) =>
          s +
          x.reach * x.observedCompatibleOpponentMass * (x.betProbability ?? 0),
        0,
      );
    const reconciled = r.hero.combos.every(
      (x) =>
        x.reach === 0 ||
        near(x.observedCompatibleOpponentMass, x.compatibleOpponentMass),
    );
    if (
      !near(observed, r.parentConditional.observedCompatibleMass) ||
      !near(observedActual, r.actualSelectedBet.observedCompatibleMass) ||
      r.coverage.compatibleMassReconciled !== reconciled
    )
      bad("observed compatible mass mismatch");
    const heroReach = r.hero.combos.reduce((s, x) => s + x.reach, 0),
      heroExpected = r.hero.combos.reduce(
        (s, x) => s + x.reach * x.compatibleOpponentMass,
        0,
      ),
      heroActual = r.hero.combos.reduce(
        (s, x) =>
          s + x.reach * x.compatibleOpponentMass * (x.betProbability ?? 0),
        0,
      );
    if (
      !near(heroReach, r.hero.ownReach) ||
      !near(heroExpected, r.hero.parentCompatibleJointMass) ||
      !near(heroActual, r.hero.actualBetJointMass) ||
      !ratio(heroActual, heroExpected, r.hero.actualBetFrequency) ||
      r.hero.combos.some(
        (x) =>
          x.reach * x.compatibleOpponentMass > 0 && x.betProbability === null,
      )
    )
      bad("hero denominators mismatch");
    if (
      r.actualChildRange.recordedJointMass > 0 &&
      (!r.actualChildRange.recordedFrequencies ||
        r.actualChildRange.recordedFrequencies.length !==
          r.child.actions.length ||
        !near(
          r.actualChildRange.recordedFrequencies.reduce((a, b) => a + b, 0),
          1,
        ))
    )
      bad("invalid recorded response frequencies");
    for (const d of [r.parentConditional, r.actualSelectedBet]) {
      if (
        !ratio(d.knownResponseMass, d.expectedCompatibleMass, d.coverage) ||
        d.knownResponseMass >
          d.observedCompatibleMass +
            Math.max(1e-10, d.observedCompatibleMass * 1e-7)
      )
        bad("known response coverage mismatch");
      if (
        !same(
          d.actions.map((x) => x.action),
          r.child.actions,
        ) ||
        !near(
          d.knownResponseMass + d.unknownResponseMass,
          d.expectedCompatibleMass,
        ) ||
        !near(
          d.actions.reduce((s, x) => s + x.mass, 0),
          d.knownResponseMass,
        ) ||
        d.observedCompatibleMass >
          d.expectedCompatibleMass +
            Math.max(1e-10, d.expectedCompatibleMass * 1e-7)
      )
        bad("response mass/identity mismatch");
      for (const a of d.actions) {
        if (
          !ratio(
            a.mass,
            d.expectedCompatibleMass,
            a.shareOfExpectedCompatibleMass,
          ) ||
          a.made.some((x) => !ratio(x.mass, a.mass, x.shareWithinAction))
        )
          bad("response fraction does not match denominator");
        if (
          !same(
            a.made.map((x) => x.relation),
            ["worse", "tie", "better"],
          ) ||
          !near(
            a.made.reduce((s, x) => s + x.mass, 0),
            a.mass,
          ) ||
          a.kind !==
            (a.action === "call"
              ? "call"
              : a.action === "fold"
                ? "fold"
                : "raise") ||
          !d.expectedCompatibleMass !==
            (a.shareOfExpectedCompatibleMass === null) ||
          a.made.some((x) => !a.mass !== (x.shareWithinAction === null))
        )
          bad("action denominators mismatch");
      }
    }
    const complete =
      r.hero.parentCompatibleJointMass > 0 &&
      r.coverage.targetAbsentLegal === 0 &&
      r.coverage.compatibleMassReconciled &&
      near(
        r.parentConditional.knownResponseMass,
        r.parentConditional.expectedCompatibleMass,
      ) &&
      near(
        r.actualSelectedBet.knownResponseMass,
        r.actualSelectedBet.expectedCompatibleMass,
      );
    if (
      r.status !==
      (r.hero.parentCompatibleJointMass === 0
        ? "unavailable"
        : complete
          ? "complete-observed"
          : "partial")
    )
      bad("coverage status mismatch");
  });
export type ActionResponseQuery = z.infer<typeof actionResponseQuery>;
export type ActionResponseResult = z.infer<typeof actionResponseResult>;
