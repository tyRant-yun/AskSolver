import {
  groupSourceKey,
  hasGroupFrequencies,
  readingGroups,
  type CoachGroupReading,
} from "../../contracts/research-coach.ts";
import {
  requestedGroupValues,
  type ValuePolicy,
} from "./coach-value-policy.ts";

// Additional requirements for open-ended group questions. Keep the existing
// exact subject/filter checks independent. Navigation alone needs no strategy.
export function needsGroupStrategy(question: string) {
  return (
    /分组|组内|每组|各组|两组|\bgroups?\b|grouped strategy/iu.test(question) &&
    /诈唬|打第[二三]枪|下注|跟注|加注|过牌|弃牌|频率|贡献|\b(?:bluff|bet|check|raise|call|fold|frequenc|contribut)/iu.test(
      question,
    ) &&
    !/(?:不用|不要|无需|别|不看|不查).{0,8}分组|只(?:讲|谈|解释)理论|只(?:需|要)?打开|theory only|just open|(?:without|ignore|skip).{0,12}groups?/iu.test(
      question,
    )
  );
}

export function groupRequirements(question: string, policy: ValuePolicy) {
  const strategy = needsGroupStrategy(question);
  const required = requestedGroupValues(question, policy);
  const compare =
    /两组|两类|分组.{0,8}(?:对比|比较)|(?:对比|比较).{0,8}(?:各组|分组)|\btwo groups\b|\bcompare\b.{0,24}\bgroups\b/iu.test(
      question,
    );
  const rates = new Map<string, Set<string>>();
  const values = new Map<string, Set<string>>();
  const enough = (seen: Map<string, Set<string>>) =>
    [...seen.values()].some((filters) => filters.size >= (compare ? 2 : 1));
  return {
    // Only after lifecycle.track and coachEvidenceEvent validation. An
    // unfiltered total cannot stand in for the requested groups. Never
    // assemble a value comparison from unrelated or single-hand receipts.
    observe(reading: CoachGroupReading) {
      if (!strategy && !required.ev && !required.eq) return;
      const groups = readingGroups(reading);
      // A selected combination, even with a ready EV, is not a breakdown.
      const filters = groups
        .filter((g) => g.coverage.positive > 0 && g.coverage.jointMass > 0)
        .map((g) => g.filter.allOf)
        .filter(
          (parts) =>
            parts.length &&
            !parts.some((p) => p.kind === "combos" && p.combos.length === 1),
        );
      if (!filters.length || reading.data.rootRelativeReach <= 0) return;
      // Two ordinary reads can cover a comparison. Never join across nodes,
      // seats, quality levels, value sources or joint-weight denominators.
      const key = groupSourceKey(reading);
      function record(seen: Map<string, Set<string>>) {
        const known = seen.get(key) ?? new Set<string>();
        for (const parts of filters) {
          const selectors = parts.map((p) =>
            JSON.stringify(p, (_k, v) =>
              Array.isArray(v) ? [...v].sort() : v,
            ),
          );
          known.add(JSON.stringify([...new Set(selectors)].sort()));
        }
        seen.set(key, known);
      }
      const hasRates = hasGroupFrequencies(reading);
      if (hasRates) record(rates);
      if (
        (required.ev || required.eq) &&
        (!strategy || hasRates) &&
        reading.data.proof.projection !== "sampled" &&
        ["archived-ready", "fixed-policy-ready"].includes(
          reading.ref.identity.valueAvailability,
        ) &&
        groups.every(
          (g) =>
            g.coverage.jointMass > 0 &&
            (!required.ev || g.evBb.state === "ready") &&
            (!required.eq || g.equity.state === "ready"),
        )
      )
        record(values);
    },
    missing() {
      const codes: string[] = [];
      if (strategy && !enough(rates)) codes.push("GROUP_EVIDENCE_UNAVAILABLE");
      if ((required.ev || required.eq) && !enough(values))
        codes.push("GROUP_VALUES_UNAVAILABLE");
      return codes;
    },
  };
}
