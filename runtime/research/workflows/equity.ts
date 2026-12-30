import { equityQuery, equityResult } from "../../../contracts/research-numeric.ts";
import { requestedNumeric } from "../numeric-coach.ts";
import { comboHand, comboKey } from "../../../src/modules/analysis/workbench-data.ts";
import { equal, Issue, label, near, verify, type Session, type Target } from "./evidence.ts";

export async function reachedEquity(s: Session, target: Target, curve: boolean) {
  if (s.id.archiveKind !== "policy-lossless-1") throw new Issue("eqPct", "REACHED_EQUITY_UNSUPPORTED");
  if (
    s.rules.frequencyOnly ||
    s.rules.eq.access !== "on-demand" ||
    !s.rules.eq.show ||
    !s.rules.eq.eager
  )
    throw new Issue("eqPct", "REACHED_EQUITY_NOT_AUTHORIZED");
  const query = equityQuery.parse({ ...s.at, target, ...(curve ? { includeDistribution: true } : {}) });
  const { raw, source } = await s.read("range.equity", query);
  const r = equityResult.safeParse(raw).data;
  verify(r && equal(r.query, query));
  s.match(r.identity);
  const c = r.coverage,
    subject = label(target),
    den = "compatible-joint-reach=" + c.jointMass;
  verify(c.positiveRows > 0 === c.jointMass > 0);
  if (target.kind === "range") verify(near(c.jointMass, c.observedRangeJointMass));
  if (target.kind === "combo") {
    verify(c.targetLegalRows === 1);
    if (s.active && subject === comboKey(s.active.combo)) verify(near(c.jointMass, s.active.jointMass));
  }
  if (!c.jointMass)
    throw new Issue(subject, c.targetAbsentLegalRows ? "NO_ARCHIVED_MASS" : "ZERO_REACH");
  if (r.equity.state !== "ready") throw new Issue(subject, "MISSING_EQ");
  if (c.targetAbsentLegalRows && target.kind !== "range")
    s.gap(subject + ".coverage", "LEGAL_ROWS_NOT_ARCHIVED");
  s.fact(
    source,
    "coverage.jointMass",
    subject,
    "jointMass",
    c.jointMass,
    "weight",
    "compatible-joint-reach",
  );
  s.fact(
    source,
    "coverage.targetArchivedRows",
    subject,
    "archivedLegal",
    c.targetArchivedRows,
    "count",
    "legal=" + c.targetLegalRows,
  );
  const point = s.fact(source, "equity.value", subject, "eqPct", r.equity.value * 100, "pct", den);
  s.fact(source, "evaluation.cacheHit", subject, "equityCacheHit", r.evaluation.cacheHit, "boolean");
  const value = {
    point,
    source,
    eq: r.equity.value,
    evaluator: r.evaluation.evaluatorSha256,
    mass: c.observedRangeJointMass,
  };
  if (!curve) return value;
  const d = r.distribution;
  if (!d) throw new Issue("equity.distribution", "INCOMPLETE_RANGE_EQUITY");
  // A target selects highlights. The x axis always covers the whole observed
  // seat range, never the target alone. Bins and quantiles use different axes.
  const whole = "observed-range-joint-mass=" + c.observedRangeJointMass;
  d.decileShares.forEach((f, i) =>
    s.fact(
      source,
      "distribution.decileShares[" + i + "]",
      "range",
      "equityBinSharePct",
      100 * f,
      "pct",
      whole,
      "EQ [" + 10 * i + "," + 10 * (i + 1) + (i === 9 ? "]" : ")"),
    ),
  );
  if (d.equityAtRangePercentile) {
    for (const [key, v] of Object.entries(d.equityAtRangePercentile))
      s.fact(
        source,
        "distribution.equityAtRangePercentile." + key,
        "range",
        "equityPercentilePct",
        100 * v,
        "pct",
        whole,
        key,
      );
  } else s.gap("equityPercentilePct", "PERCENTILES_NOT_REPORTED");
  const seen = new Set<string>();
  for (const [i, h] of d.hands.entries()) {
    const name = comboKey(h.combo),
      path = "distribution.hands[" + i + "].";
    verify(
      !seen.has(name) &&
        new Set([...s.id.board, ...name.match(/../g)!]).size === s.id.board.length + 2 &&
        (target.kind === "combo"
          ? name === target.combo && near(h.equity, r.equity.value)
          : target.kind === "hand" && comboHand(name) === target.hand),
    );
    seen.add(name);
    s.fact(
      source,
      path + "higherShare",
      name,
      "higherEquitySharePct",
      h.higherShare * 100,
      "pct",
      whole,
    );
    s.fact(source, path + "tiedShare", name, "tiedEquitySharePct", h.tiedShare * 100, "pct", whole);
  }
  return value;
}

// Each reached-equity read is a separately authenticated receipt. Pin the
// evaluator and denominator before comparing two targets, and cite both.
export async function compareEquities(s: Session, targets: Target[], curve = false) {
  if (targets.length > 4) throw new Issue("eqPct", "READ_LIMIT");
  if (s.ask.selection?.combo && targets.length > 1) throw new Issue("eqPct", "SELECTION_MISMATCH");
  let first: Awaited<ReturnType<typeof reachedEquity>> | undefined;
  for (const t of targets) {
    const item = await reachedEquity(s, t, curve && !first);
    if (!first) {
      first = item;
      continue;
    }
    verify(item.evaluator === first.evaluator && near(item.mass, first.mass));
    s.fact(
      first.source,
      "equity.value - " + item.source.ref + ".equity.value",
      first.point.subject + " - " + item.point.subject,
      "eqDeltaPp",
      100 * (first.eq - item.eq),
      "pp",
      first.point.denominator + " vs " + item.point.denominator,
    );
  }
  if (curve) s.display("ranges");
}

export async function distribution(s: Session) {
  if (!(s.requestedValues?.eq ?? requestedNumeric(s.ask.question)?.needsEq))
    throw new Issue("eqPct", "NO_EXPLICIT_VALUE_PERMISSION");
  const targets = s.targets([s.ask.selection?.combo ? "current" : "range"]);
  if (targets.length > 2 || (targets.length === 2 && !targets.some((t) => t.kind === "range")))
    throw new Issue("equity.distribution", "ONE_RANGE_AND_HIGHLIGHT_ONLY");
  const t = targets.find((t) => t.kind !== "range") ?? targets[0];
  await compareEquities(s, targets.length === 2 ? [t, { kind: "range" }] : [t], true);
}
