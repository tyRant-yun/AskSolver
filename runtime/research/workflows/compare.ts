import { displayedActions } from "../../analysis/displayed-actions.ts";
import { z } from "zod";
import { closeReportEv } from "../../../contracts/research-contributions.ts";
import { rangeAnalyzeQuery, rangeAnalyzeResult } from "../../../contracts/research-matrix.ts";
import { type StudyRow } from "../../../contracts/solver/offline-study.ts";
import { actionSizeNumbers } from "../../../src/modules/analysis/action-label.ts";
import { classifyCombo } from "../../../src/modules/analysis/hand-classification.ts";
import { comboHand, comboKey } from "../../../src/modules/analysis/workbench-data.ts";
import { consistentComboValues, requestedNumeric, verifiedValueNode } from "../numeric-coach.ts";
import { matrixQuerySha, rangeClassificationVersion } from "../range-matrix.ts";
import { evidenceIdentity } from "../turn-recovery.ts";
import {
  equal,
  label,
  near,
  rowSchema,
  verify,
  Issue,
  type Origin,
  type Session,
  type Target,
} from "./evidence.ts";
import { compareEquities, reachedEquity } from "./equity.ts";

type Values = { ev: boolean; eq: boolean };
type Vector = {
  subject: string;
  mass: number | null;
  base: string;
  source: Origin;
  frequencies: (number | null)[];
  ev: (number | null)[];
  evBb: number | null;
  eq: number | null;
  combo?: StudyRow;
};
type Field = "ev" | "freq" | "value" | "eq";
function location(v: Vector, key: Field, i?: number) {
  if (v.mass === null) return "node.frequencies[" + i + "]";
  if (v.combo) {
    if (key === "ev") return v.base + "actionEv[" + i + "]";
    if (key === "freq") return v.base + "strategy[" + i + "]";
    return v.base + (key === "value" ? "ev" : "eq");
  }
  if (key === "ev") return v.base + "actions[" + i + "].fixedActionEvBb.value";
  if (key === "freq") return v.base + "actions[" + i + "].conditionalFrequency.value";
  return v.base + (key === "value" ? "evBb.value" : "equity.value");
}
const denominatorOf = (v: Vector) =>
  v.mass === null ? "actor-range-compatible-joint-reach" : "compatible-joint-reach=" + v.mass;
function summary(s: Session, v: Vector, values: Values) {
  const { source, subject, frequencies, ev, evBb, eq } = v;
  const denominator = denominatorOf(v);
  if (v.combo || rowSchema.shape.combo.safeParse(subject).success) {
    const c = classifyCombo(subject, s.id.board, true);
    if (c) {
      const path = v.combo ? v.base + "combo" : v.base + "filter.allOf[0].combos[0]";
      if (s.active && comboKey(s.active.combo) === subject && s.view.combo?.made)
        verify(s.view.combo.made === c.made);
      s.fact(source, path, subject, "made", c.made, "category", "current-board");
      if (c.draws.length)
        s.fact(source, path, subject, "draws", c.draws.join(" · "), "category", "current-board");
      if (c.details.length)
        s.fact(source, path, subject, "madeDetail", c.details.join(" · "), "category", "current-board");
    }
  }
  if (values.ev) {
    if (evBb === null) s.gap(subject + ".evBb", "MISSING_EV");
    else s.fact(source, location(v, "value"), subject, "evBb", evBb, "bb", denominator);
  }
  if (values.eq) {
    if (eq === null) s.gap(subject + ".eqPct", "MISSING_EQ");
    else s.fact(source, location(v, "eq"), subject, "eqPct", eq * 100, "pct", denominator);
  }
  const { actions } = s.id;
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i],
      frequency = frequencies[i],
      fixed = ev[i];
    if (frequency != null)
      s.fact(
        source,
        location(v, "freq", i),
        subject,
        "frequencyPct",
        frequency * 100,
        "pct",
        denominator,
        a,
      );
    else s.gap(subject + "." + a, "FREQUENCY_UNAVAILABLE");
    if (!values.ev) continue;
    if (fixed != null)
      s.fact(source, location(v, "ev", i), subject, "actionEvBb", fixed, "bb", denominator, a);
    else s.gap(subject + "." + a, "ACTION_EV_UNAVAILABLE");
    if (i > 0 && fixed != null && ev[0] != null)
      s.fact(
        source,
        location(v, "ev", 0) + " - " + location(v, "ev", i),
        subject,
        "actionEvDeltaBb",
        ev[0] - fixed,
        "bb",
        denominator,
        actions[0] + " - " + a,
      );
  }
  for (const kind of ["bet", "raise"]) {
    const indexes = actions.flatMap((a, i) => (a.startsWith(kind + "-to:") ? [i] : []));
    if (indexes.length > 1 && indexes.every((i) => frequencies[i] != null))
      s.fact(
        source,
        indexes.map((i) => location(v, "freq", i)).join(" + "),
        subject,
        "totalFrequencyPct",
        100 * indexes.reduce((n, i) => n + frequencies[i]!, 0),
        "pct",
        denominator,
        kind,
      );
  }
}
function differences(s: Session, a: Vector, b: Vector, values: Values) {
  const subject = a.subject + " - " + b.subject;
  const den = denominatorOf(a) + " vs " + denominatorOf(b);
  if (
    rowSchema.shape.combo.safeParse(a.subject).success &&
    rowSchema.shape.combo.safeParse(b.subject).success &&
    comboHand(a.subject) === comboHand(b.subject)
  ) {
    const p = a.base + "filter.allOf[0].combos[0] vs " + b.base + "filter.allOf[0].combos[0]";
    const unique = (x: string, y: string) =>
      x
        .match(/../g)!
        .filter((card) => !y.includes(card))
        .join(" ");
    s.fact(
      a.source,
      p,
      subject,
      "removedCards",
      unique(a.subject, b.subject),
      "cards",
      "first hand only",
    );
    s.fact(
      a.source,
      p,
      subject,
      "releasedCards",
      unique(b.subject, a.subject),
      "cards",
      "second hand only",
    );
  }
  const diff = (
    key: Field,
    metric: string,
    x: number | null,
    y: number | null,
    unit: "pp" | "bb",
    i?: number,
  ) => {
    if (x == null || y == null) return;
    s.fact(
      a.source,
      location(a, key, i) + " - " + location(b, key, i),
      subject,
      metric,
      (x - y) * (unit === "pp" ? 100 : 1),
      unit,
      den,
      i === undefined ? undefined : s.id.actions[i],
    );
  };
  if (values.ev) diff("value", "evDeltaBb", a.evBb, b.evBb, "bb");
  if (values.eq) diff("eq", "eqDeltaPp", a.eq, b.eq, "pp");
  s.id.actions.forEach((_, i) => {
    diff("freq", "frequencyDeltaPp", a.frequencies[i], b.frequencies[i], "pp", i);
    if (values.ev) diff("ev", "fixedEvDeltaBb", a.ev[i], b.ev[i], "bb", i);
  });
}
export function sizes(s: Session) {
  const l = s.ledger;
  if (!s.id.actions.some((a) => a.includes("-to:"))) return;
  if (!l || l.status !== "verified" || !l.streetCommitmentsBb) {
    s.gap("actionSizePct", "LEDGER_UNAVAILABLE");
    return;
  }
  verify(
    l.potBb === s.node.potBb &&
      l.actor === s.id.actor &&
      equal(
        l.actions.map((a) => a.action),
        s.id.actions,
      ) &&
      equal(
        l.history.map((h) => (h.kind === "action" ? h.index : h.card)),
        s.id.path,
      ),
  );
  const ctx = { actor: s.id.seat, potBb: l.potBb, investedBb: l.streetCommitmentsBb };
  for (const [i, a] of l.actions.entries()) {
    if (!a.action.includes("-to:")) continue;
    const to = Number(a.action.split(":")[1]) / 100;
    const spec = actionSizeNumbers(to, ctx);
    verify(
      spec &&
        a.index === i &&
        a.toBb === to &&
        a.increaseAboveCallBb === spec.increaseAboveCallBb &&
        a.addedBb === spec.addedBb &&
        a.relativePotBasis === spec.relativePotBasis &&
        a.relativePotFraction === spec.relativePotFraction &&
        a.relativePotBasis === (a.action.startsWith("bet") ? "current-pot" : "pot-after-call"),
    );
    const path = "node.ledgerFacts.actions[" + i + "].";
    s.fact(s.initial, path + "toBb", "node", "actionToBb", to, "bb", "street-total", a.action);
    if (s.requestedValues && a.allIn === true && a.addedBb != null && l.remainingStacksBb) {
      verify(Math.abs(a.addedBb - l.remainingStacksBb[s.id.seat]) < 1e-8);
      s.fact(s.initial, path + "allIn", "node", "actionAllIn", true, "boolean", "actor-stack", a.action);
    }
    s.fact(
      s.initial,
      path + "relativePotFraction",
      "node",
      "actionSizePct",
      100 * a.relativePotFraction,
      "pct",
      a.relativePotBasis,
      a.action,
    );
    if (a.action.startsWith("raise"))
      s.fact(
        s.initial,
        path + "increaseAboveCallBb",
        "node",
        "raiseAboveCallBb",
        a.increaseAboveCallBb,
        "bb",
        "above-call",
        a.action,
      );
  }
}
function filter(t: Target) {
  return {
    allOf:
      t.kind === "combo"
        ? [{ kind: "combos", combos: [t.combo] }]
        : t.kind === "hand"
          ? [{ kind: "hand-class", hands: [t.hand] }]
          : [],
  };
}

// The authenticated view already carries both distributions. A displayed
// marginal does not disclose absolute range mass, coverage or a class mix.
function viewRates(s: Session, subjects: Target[]) {
  const share = s.selectedShare && subjects.length===1 && subjects[0].kind==="combo" &&
    s.plan.metrics?.includes("share") ? s.selectedShare : undefined;
  if (
    s.plan.metrics?.some(
      (x) => !(share && x==="share") && !/^(?:frequency|frequencyPct|frequencyDeltaPp|strategy|freq|频率|策略)$/iu.test(x),
    )
  )
    return false;
  const selected = s.active;
  if (
    !subjects.every(
      (t) =>
        t.kind === "range" || (t.kind === "combo" && selected && t.combo === comboKey(selected.combo)),
    )
  )
    return false;
  const result: Vector[] = [];
  for (const t of subjects) {
    const row = t.kind === "combo" ? selected : undefined;
    const f = row ? row.strategy : s.node.frequencies;
    verify(
      f &&
        f.length === s.id.actions.length &&
        f.every((n) => n >= 0 && n <= 1) &&
        Math.abs(f.reduce((a, b) => a + b, 0) - 1) <= 1e-5,
    );
    result.push({
      subject: label(t),
      mass: row?.jointMass ?? null,
      source: s.initial,
      combo: row,
      base: row ? "facts.combo." : "node.",
      frequencies: f,
      ev: [],
      evBb: null,
      eq: null,
    });
  }
  const ratesOnly = { ev: false, eq: false };
  for (const v of result) {
    if (v.mass !== null)
      s.fact(
        s.initial,
        "facts.combo.jointMass",
        v.subject,
        "jointMass",
        v.mass,
        "weight",
        "compatible-joint-reach",
      );
    if (share && v.mass!==null)
      s.fact(s.initial,"facts.selectedShare",v.subject,"sharePct",100*share.share,"pct","observed-range-joint-mass="+share.total);
    summary(s, v, ratesOnly);
  }
  if (result.length === 2) differences(s, result[0], result[1], ratesOnly);
  return true;
}

// One grouped read, including overlapping groups. The service computes on
// physical rows, not on the representative sample or equally weighted hands.
async function groups(s: Session, targets: Target[], values: Values) {
  const includeValues = values.ev || values.eq;
  const input = rangeAnalyzeQuery.parse({
    ...s.at,
    includeValues,
    sampleLimit: 0,
    groups: targets.map((t, i) => ({ id: "g" + i, filter: filter(t) })),
  });
  const { raw, source } = await s.read("range.analyze", input);
  const r = rangeAnalyzeResult.safeParse(raw).data;
  verify(
    r &&
      r.groups.length === targets.length &&
      r.proof.querySha256 === matrixQuerySha(input) &&
      r.proof.classificationVersion === rangeClassificationVersion &&
      r.proof.sourceQuality === s.view.quality &&
      r.proof.projection !== "sampled" &&
      near(r.rootRelativeReach, s.node.absoluteReach),
  );
  s.match(r.proof.identity);
  if (includeValues)
    verify(
      r.proof.identity.valueAvailability ===
        (s.id.archiveKind === "legacy-valued" ? "archived-ready" : "fixed-policy-ready"),
    );
  const rows: Vector[] = [];
  for (const [i, g] of r.groups.entries()) {
    verify(g.id === input.groups[i].id && equal(g.filter, input.groups[i].filter));
    const target = targets[i],
      subject = label(target),
      base = "groups[" + i + "].",
      c = g.coverage;
    verify(
      near(c.observedRangeJointMass, r.groups[0].coverage.observedRangeJointMass) &&
        c.positive <= c.archivedLegal &&
        (c.jointMass === 0) === (c.positive === 0),
    );
    const mass = c.jointMass;
    s.fact(
      source,
      base + "coverage.jointMass",
      subject,
      "jointMass",
      mass,
      "weight",
      "compatible-joint-reach",
    );
    s.fact(
      source,
      base + "coverage.archivedLegal",
      subject,
      "archivedLegal",
      c.archivedLegal,
      "count",
      "legal=" + c.legal,
    );
    s.fact(
      source,
      base + "coverage.positive",
      subject,
      "positiveCombos",
      c.positive,
      "count",
      "archived=" + c.archivedLegal,
    );
    if (c.absentLegal && target.kind !== "range")
      s.gap(subject + ".coverage", "LEGAL_ROWS_NOT_ARCHIVED");
    if (!mass) {
      s.gap(subject, c.absentLegal ? "NO_ARCHIVED_MASS" : "ZERO_REACH");
      continue;
    }
    verify(
      c.observedRangeJointMass > 0 &&
        g.share.state === "ready" &&
        near(g.share.value, mass / c.observedRangeJointMass),
    );
    s.fact(
      source,
      base + "share.value",
      subject,
      "sharePct",
      100 * g.share.value,
      "pct",
      "observed-range-joint-mass=" + c.observedRangeJointMass,
    );
    const frequencies = g.actions.map((a) => a.conditionalFrequency.value);
    if (target.kind === "range")
      verify(
        near(mass, c.observedRangeJointMass) &&
          frequencies.every(
            (f, j) => f !== null && s.node.frequencies && near(f, s.node.frequencies[j]),
          ),
      );
    if (target.kind === "combo") {
      verify(c.physical === 1 && c.legal === 1 && c.positive === 1);
      if (s.active && subject === comboKey(s.active.combo))
        verify(
          near(mass, s.active.jointMass) &&
            frequencies.every(
              (f, j) => f !== null && s.active?.strategy && near(f, s.active.strategy[j]),
            ),
        );
    }
    if (frequencies.every((f) => f !== null))
      verify(Math.abs(frequencies.reduce((a, b) => a + b, 0) - 1) <= 1e-5);
    // The group's strategy EV is a mixture of the EVs of hands that
    // actually choose each action. Fixed action EV has a different denominator.
    if (
      values.ev &&
      g.evBb.state === "ready" &&
      g.actions.every((a) => !a.selectedJointMass || a.selectionConditionedEvBb.state === "ready")
    ) {
      const mixed =
        g.actions.reduce(
          (total, a) => total + a.selectedJointMass * (a.selectionConditionedEvBb.value ?? 0),
          0,
        ) / mass;
      verify(closeReportEv(mixed, g.evBb.value));
    }
    for (const [j, a] of g.actions.entries()) {
      const f = frequencies[j];
      if (f !== null) verify(near(f * mass, a.selectedJointMass));
      if (a.observedRangeContribution.state === "ready")
        verify(near(a.observedRangeContribution.value, a.selectedJointMass / c.observedRangeJointMass));
      if (values.ev && a.selectionConditionedEvBb.state === "ready") {
        verify(a.selectedJointMass > 0);
        if (target.kind === "combo" && a.fixedActionEvBb.state === "ready")
          verify(closeReportEv(a.selectionConditionedEvBb.value, a.fixedActionEvBb.value));
      }
      if (values.ev && a.selectionConditionedEvBb.state === "ready" && target.kind !== "combo") {
        s.fact(
          source,
          base + "actions[" + j + "].selectionConditionedEvBb.value",
          subject,
          "selectionConditionedEvBb",
          a.selectionConditionedEvBb.value,
          "bb",
          "selected-joint-mass=" + a.selectedJointMass,
          a.action,
        );
      }
    }
    const v: Vector = {
      subject,
      source,
      mass,
      base,
      frequencies,
      ev: g.actions.map((a) => a.fixedActionEvBb.value),
      evBb: g.evBb.value,
      eq: g.equity.value,
    };
    summary(s, v, values);
    if (rows.length && rows[0].subject === label(targets[0])) differences(s, rows[0], v, values);
    rows.push(v);
    if (
      values.ev &&
      target.kind !== "combo" &&
      g.actions.some((a) => a.selectedJointMass > 0 && a.selectionConditionedEvBb.state !== "ready")
    )
      s.gap(subject + ".selectionConditionedEvBb", "MISSING_SELECTED_ACTION_EV");
  }
  return rows.length;
}

async function comboValues(s: Session, combo: string, want: Values) {
  const focused = s.active && comboKey(s.active.combo) === combo ? s.active : undefined;
  let row = focused,
    source = s.initial,
    base = "facts.combo.",
    node = s.node;
  const ready = ["archived-ready", "fixed-policy-ready"].includes(s.id.valueAvailability);
  if (ready && focused) verify(verifiedValueNode(s.id, node));
  else {
    // The host cache is keyed by the validated request. Preserve the
    // selection's card order on the wire, using comboKey for comparisons.
    const selected = s.ask.selection?.combo ?? s.ask.focus?.combo;
    const input = selected && comboKey(selected) === combo ? selected : combo;
    const visibleOnly =
      !!s.requestedValues &&
      !!focused &&
      want.ev &&
      !want.eq &&
      s.rules.eq.access === "none" &&
      s.rules.ev.access === "on-demand";
    const { raw, source: origin } = await s.read("combo.inspect", {
      ...s.at,
      combo: input,
      includeValues: !visibleOnly,
    });
    const r = z.object({ node: z.unknown(), seat: z.number() }).safeParse(raw).data;
    const identity = evidenceIdentity(raw, s.id.seat);
    row = rowSchema.safeParse(raw).data;
    verify(
      r &&
        r.seat === s.id.seat &&
        row &&
        identity &&
        comboKey(row.combo) === combo &&
        row.handClass === comboHand(combo),
    );
    s.match(identity);
    node = s.matchNode(r.node);
    if (visibleOnly) {
      const projection = z.object({ displayedActions }).safeParse(raw).data?.displayedActions;
      if (!projection) throw new Issue(combo, "NO_DISPLAYED_ACTION_VALUES");
      verify(
        projection.archiveSha256 === s.id.studyId &&
          projection.gameId === s.id.gameId &&
          projection.seat === s.id.seat &&
          equal(projection.board, s.id.board) &&
          equal(projection.path, s.id.path) &&
          equal(projection.actions, s.id.actions) &&
          comboKey(projection.combo) === combo &&
          projection.jointMass === row.jointMass &&
          equal(projection.strategy, row.strategy) &&
          (!s.id.evaluatorSha256 || projection.evaluatorSha256 === s.id.evaluatorSha256),
      );
      row = { ...row, ev: projection.ev, actionEv: projection.actionEv };
    } else {
      if (!["archived-ready", "fixed-policy-ready"].includes(identity.valueAvailability))
        throw new Issue(combo, "VALUES_UNAVAILABLE");
      verify(verifiedValueNode(identity, node));
    }
    if (focused)
      verify(
        equal(row.strategy, focused.strategy) &&
          row.jointMass === focused.jointMass &&
          row.opponentMass === focused.opponentMass &&
          row.reach === focused.reach,
      );
    source = origin;
    base = visibleOnly ? "displayedActions." : "";
  }
  verify(row && !row.blocked && near(row.reach * row.opponentMass, row.jointMass));
  if (!row.jointMass) throw new Issue(combo, "ZERO_COMBO_REACH");
  verify(
    row.strategy &&
      row.strategy.length === s.id.actions.length &&
      row.strategy.every((f) => f >= 0 && f <= 1) &&
      Math.abs(row.strategy.reduce((n, f) => n + f, 0) - 1) <= 1e-5 &&
      (!want.ev || consistentComboValues(row, s.id.actions.length)) &&
      (!want.eq || row.eq === null || row.eq <= 1),
  );
  const cache = z.object({ cacheHit: z.boolean() }).safeParse(node.evaluation).data;
  if (cache) s.fact(source, "node.evaluation.cacheHit", combo, "cacheHit", cache.cacheHit, "boolean");
  s.fact(
    source,
    base + "jointMass",
    combo,
    "jointMass",
    row.jointMass,
    "weight",
    "compatible-joint-reach",
  );
  const fallback =
    want.eq &&
    row.eq === null &&
    s.id.archiveKind === "policy-lossless-1" &&
    s.rules.eq.access === "on-demand";
  summary(
    s,
    {
      subject: combo,
      source,
      base,
      mass: row.jointMass,
      frequencies: row.strategy,
      ev: row.actionEv ?? [],
      evBb: row.ev,
      eq: row.eq,
      combo: row,
    },
    { ev: want.ev, eq: want.eq && !fallback },
  );
  if (fallback) await reachedEquity(s, { kind: "combo", combo }, false);
}

export async function compare(s: Session) {
  if (s.id.kind !== "decision" || s.id.actor !== s.id.seat)
    throw new Issue("strategy", "NOT_ACTING_SEAT");
  if (s.id.actions.length > 16) throw new Issue("strategy", "MENU_TOO_LARGE");
  s.requestedActions();
  const values = s.plan.intent === "values.compare";
  const subjects = s.targets(
    s.current || s.hand ? (values ? ["current"] : ["current", "range"]) : ["range"],
  );
  const single = subjects.length === 1 ? subjects[0] : undefined;
  const numeric = s.requestedValues ? undefined : requestedNumeric(s.ask.question);
  const want = {
    ev:
      values &&
      (s.requestedValues?.ev ?? (numeric?.metric === "ev")) &&
      s.rules.ev.eager &&
      s.rules.ev.show &&
      s.rules.ev.access !== "none",
    eq:
      values &&
      (s.requestedValues?.eq ?? !!numeric?.needsEq) &&
      s.rules.eq.eager &&
      s.rules.eq.show &&
      s.rules.eq.access !== "none",
  };
  if (values) {
    if (s.rules.frequencyOnly || (!want.ev && !want.eq))
      throw new Issue("values", "NO_EXPLICIT_VALUE_PERMISSION");
    const direct = s.numeric;
    if (direct?.menuMissing) throw new Issue("values", "ACTION_NOT_IN_MENU");
    if (direct?.boardBlocked) throw new Issue("values", "BOARD_BLOCKED");
    if (["absent", "error"].includes(s.id.valueAvailability))
      throw new Issue("values", "VALUES_UNAVAILABLE");
    // Reached EQ has a separate evaluator. Do not touch a policy EV subtree
    // to answer only an equity question, even if the wider read is cheaper.
    if (
      !want.ev &&
      s.id.archiveKind === "policy-lossless-1" &&
      !(
        single?.kind === "combo" &&
        s.active &&
        comboKey(s.active.combo) === single.combo &&
        s.id.valueAvailability === "fixed-policy-ready" &&
        s.active.eq != null
      )
    ) {
      await compareEquities(s, subjects);
      return;
    }
    const existing =
      single?.kind === "combo" &&
      s.active &&
      comboKey(s.active.combo) === single.combo &&
      verifiedValueNode(s.id, s.node);
    const projected =
      s.requestedValues &&
      s.id.archiveKind === "policy-lossless-1" &&
      single?.kind === "combo" &&
      s.active &&
      comboKey(s.active.combo) === single.combo &&
      want.ev &&
      !want.eq &&
      s.rules.eq.access === "none" &&
      s.rules.ev.access === "on-demand";
    if (!existing && !projected && (s.rules.eq.access === "none" || s.rules.ev.access === "none"))
      throw new Issue("values", "COMBINED_READ_FORBIDDEN");
    if (
      s.id.archiveKind !== "legacy-valued" &&
      (s.rules.ev.access === "existing" || s.rules.eq.access === "existing") &&
      single?.kind !== "combo"
    )
      throw new Issue("values", "NO_VERIFIED_GROUP_CACHE");
  }
  sizes(s);
  if (values && single?.kind === "combo") await comboValues(s, single.combo, want);
  else if ((values || !viewRates(s, subjects)) && !(await groups(s, subjects, want))) return;
  s.display("strategy", subjects[0]);
}
