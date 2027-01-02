import { decimal, readingCombo } from "../../../../contracts/research-lesson.ts";
import { comboKey } from "../../../../src/modules/analysis/workbench-data.ts";
import { WorkflowError } from "../model.ts";
import type { Fact } from "../protocol.ts";
import { pair, physical } from "./targets.ts";

function requireSame(condition: unknown): asserts condition {
  if (!condition) throw new WorkflowError("stale");
}
const near = (a: number, b: number, scale = Math.max(Math.abs(a), Math.abs(b))) =>
  Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-7 * scale;
const relations = ["worse", "tie", "better"] as const;

// The denominator here is a specific response, not the range that faced
// the bet. Independent of showdown equity or the probability of that response.
export function currentMade(facts: Fact[], response: Fact) {
  if (
    response.source.op !== "action.response" ||
    !response.source.ref ||
    !physical(response.subject) ||
    response.metric !== "responsePct" ||
    !response.action ||
    response.action === "fold" ||
    !(Number(response.value) > 0)
  )
    return;
  const sameReceipt = (x: Fact) =>
    x.source.op === response.source.op &&
    x.source.ref === response.source.ref &&
    x.subject === response.subject;
  const coverage = facts.find((x) => sameReceipt(x) && x.metric === "responseCoveragePct");
  if (!coverage || Number(coverage.value) < 99.99999) return;
  const prefix = response.source.path.slice(0, -"shareOfExpectedCompatibleMass".length);
  const group = facts.filter(
    (x) => sameReceipt(x) && x.action === response.action && x.metric.startsWith("opponentMade."),
  );
  if (!group.length) return;
  requireSame(group.length === 3 && response.source.path.endsWith(".shareOfExpectedCompatibleMass"));
  const values = relations.map((name, i) => {
    const f = group.find((x) => x.metric === "opponentMade." + name + "Pct");
    requireSame(
      f &&
        f.unit === "pct" &&
        typeof f.value === "number" &&
        f.value >= 0 &&
        f.value <= 100 &&
        f.source.path === prefix + "made[" + i + "].shareWithinAction",
    );
    return f.value;
  });
  requireSame(
    near(
      values.reduce((s, x) => s + x, 0),
      100,
    ),
  );
  return { worse: values[0], tie: values[1], better: values[2] };
}

function sheet(facts: Fact[], c: Fact) {
  const peers = facts.filter(
    (x) => x.source.op === "action.response" && x.source.ref === c.source.ref && x.subject === c.subject,
  );
  const m = peers.find((x) => x.metric === "responseOpponentMass" && x.action === c.action);
  if (!m?.removal || !c.source.ref || !physical(c.subject)) return;
  const parts = peers.filter((r) => r.metric === "responsePct");
  requireSame(
    m.unit === "weight" &&
      typeof m.value === "number" &&
      m.value > 0 &&
      m.source.path === "hero.combos[0].compatibleOpponentMass" &&
      parts.length > 0 &&
      parts.every(
        (x, i) =>
          x.action && x.source.path === "actualSelectedBet.actions[" + i + "].shareOfExpectedCompatibleMass",
      ) &&
      near(
        parts.reduce((s, r) => s + Number(r.value), 0),
        100,
      ),
  );
  const excluded = new Map(m.removal.excluded.map((r) => [comboKey(r.combo), r]));
  return {
    hand: readingCombo(c.subject),
    mass: m.value,
    parts,
    excluded,
    live: m.removal.live,
    reach: m.removal.reach,
  };
}

// The child strategy and own-reach weights do not change when the queried
// hero hand changes. A row blocked only in A enters B; a row blocked only in
// B leaves. A shared exclusion never contributes to either direction.
export function removalComparison(facts: Fact[], choices: Fact[], name: (action: string) => string) {
  if (
    choices.length !== 2 ||
    !choices[0].action ||
    choices.some(
      (c) =>
        c.action !== choices[0].action || c.metric !== "responseCoveragePct" || Number(c.value) < 99.99999,
    )
  )
    return;
  const a = sheet(facts, choices[0]),
    b = sheet(facts, choices[1]);
  if (!a || !b || comboKey(a.hand) === comboKey(b.hand)) return;
  requireSame(
    a.live === b.live &&
      near(a.reach, b.reach) &&
      a.parts.length === b.parts.length &&
      a.parts.every((f, i) => f.action === b.parts[i].action),
  );
  type Sheet = NonNullable<ReturnType<typeof sheet>>;
  function unique(x: Sheet, y: Sheet) {
    const rows = [];
    for (const [key, r] of x.excluded) {
      const other = y.excluded.get(key);
      requireSame(pair(key).some((c) => pair(y.hand).includes(c)) === !!other);
      if (other) {
        requireSame(
          near(r.reach, other.reach) && JSON.stringify(r.strategy) === JSON.stringify(other.strategy),
        );
      } else rows.push(r);
    }
    return rows.sort((u, v) => v.reach - u.reach || u.combo.localeCompare(v.combo));
  }
  const enter = unique(a, b),
    leave = unique(b, a);
  if (!enter.length && !leave.length) return;
  if ([...enter, ...leave].some((r) => !r.strategy)) return;
  function describe(list: typeof enter) {
    if (!list.length) return "无";
    const names = list
      .slice(0, 3)
      .map((r) => readingCombo(r.combo))
      .join("、");
    return (
      names +
      (list.length > 3 ? " 等 " + list.length + " 个组合" : "") +
      "（合计权重 " +
      decimal(effect(list), 5) +
      "）"
    );
  }
  const effect = (rows: typeof enter, i?: number) =>
    rows.reduce((s, r) => s + r.reach * (i == null ? 1 : r.strategy![i]), 0);
  requireSame(near(a.mass + effect(enter) - effect(leave), b.mass, Math.max(a.mass, b.mass)));
  const changes = a.parts.map((r, i) => {
    const old = (a.mass * Number(r.value)) / 100,
      current = (b.mass * Number(b.parts[i].value)) / 100;
    const added = effect(enter, i),
      removed = effect(leave, i);
    requireSame(near(old + added - removed, current, Math.max(a.mass, b.mass)));
    const action = name(r.action!);
    return {
      action,
      added,
      removed,
      text:
        action +
        "权重" +
        (near(old, current)
          ? "不变"
          : "从 " +
            decimal(old, 5) +
            " 变为 " +
            decimal(current, 5) +
            (current > old ? "，净增 " : "，净减 ") +
            decimal(Math.abs(current - old), 5)),
    };
  });
  const before = a.live - a.excluded.size,
    after = b.live - b.excluded.size;
  const counts =
    before === after
      ? "对手的正权重相容组合都是 " + before + " 个"
      : "对手的正权重相容组合从 " + before + " 个变为 " + after + " 个";
  const sole = changes.filter((x) => x.added > 0 || x.removed > 0);
  const explain = sole.length === 1 ? "这些变动的组合在存档中都选择" + sole[0].action + "。" : "";
  return (
    "从 " +
    a.hand +
    " 换到 " +
    b.hand +
    "，" +
    counts +
    "。新进入的组合为 " +
    describe(enter) +
    "，不再相容的组合为 " +
    describe(leave) +
    "。" +
    explain +
    changes.map((x) => x.text).join("，") +
    "。"
  );
}
