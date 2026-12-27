import { z } from "zod";
import { isDeepStrictEqual as equal } from "node:util";
import {
  sensitivityCard,
  sensitivityVersion,
  type SensitivityEvidence,
} from "../../contracts/research-sensitivity.ts";
import {
  action,
  card,
  digest,
  hand,
  path,
  seat,
} from "../../contracts/research-paired.ts";
import { bet } from "../../contracts/research-study-note.ts";
import type { TwoStreetPlan } from "../../src/modules/analysis/coach-underbluff.ts";
import { pairedHeader } from "../../contracts/research-paired-report.ts";
import { experimentQuality } from "../../src/modules/analysis/coach-paired.ts";
import { hash } from "../store.ts";

const num = z.number(),
  board = card.array().min(4).max(5);
const rule = z.object({
  id: z.string(),
  street: z.enum(["turn", "river"]),
  path,
  action: bet,
  hands: hand.array().min(1).max(12),
  filter: z.literal("all"),
  method: z.literal("frequency"),
  change: z.literal(-1),
  redistribute: z.literal("check"),
});
const scenario = z.object({
  scale: num.min(0.01).max(0.8),
  weight: z.literal(1),
});
const header = z.object({
  version: z.literal(sensitivityVersion),
  algorithm: z.literal("exact-best-response/1"),
  qualityBasis: pairedHeader.shape.qualityBasis,
  mode: z.literal("response"),
  units: z.literal("centered-bb"),
  referenceStudyId: digest,
  referencePolicySha256: digest,
  referenceRoot: path,
  referencePath: path,
  rootBoard: card.array().length(4),
  rootPotCbb: num.positive(),
  engineCommit: z.string().regex(/^[a-f0-9]{40}$/),
  actor: seat,
  observe: path,
  plan: z.object({
    studyId: digest,
    root: path,
    path,
    mode: z.literal("response"),
    rounds: z.literal(1),
    rule: z.object({
      version: z.literal(sensitivityVersion),
      kind: z.literal("opponent"),
      policySha256: digest,
      observe: path,
      model: z.object({
        version: z.literal("asksolver.opponent-model/1"),
        name: z.literal("Two-street bet reduction"),
        seat,
        conflict: z.literal("reject"),
        overrides: z.array(z.never()).length(0),
        rules: rule.array().length(2),
      }),
      scenarios: scenario.array().length(2),
    }),
  }),
  selection: z.object({
    nodes: z.literal(2),
    skippedUnreachable: z.literal(0),
    sites: z
      .array(
        z.object({
          path,
          board,
          actions: action.array(),
          affected: num,
          clipped: z.literal(0),
          composed: z.literal(0),
        }),
      )
      .length(2),
    scenarios: z
      .array(
        z.object({
          affected: num,
          clipped: z.literal(0),
          composed: z.literal(0),
          unreachableRows: z.literal(0),
        }),
      )
      .length(2),
  }),
});
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("原档、两档计划或核对回执不一致，已停止。");
}
function selection(h: z.infer<typeof header>) {
  const { plan, selection: s } = h;
  const { model, scenarios } = plan.rule;
  check(
    plan.studyId === h.referenceStudyId &&
      plan.rule.policySha256 === h.referencePolicySha256 &&
      equal(plan.root, h.referenceRoot) &&
      equal(plan.path, h.referencePath) &&
      equal(plan.root, plan.path) &&
      equal(h.observe, plan.rule.observe) &&
      h.actor === model.seat &&
      scenarios[0].scale < scenarios[1].scale,
  );
  let matched = false;
  const changes = model.rules.map((r, i) => {
    const n = s.sites.find((n) => equal(n.path, r.path));
    check(
      n &&
        r.street === (i ? "river" : "turn") &&
        r.id === r.street &&
        n.board.length === 4 + i &&
        equal(n.board.slice(0, 4), h.rootBoard) &&
        n.affected === r.hands.length &&
        n.actions.includes("check") &&
        n.actions.includes(r.action) &&
        (!i
          ? equal(plan.root, r.path)
          : equal(plan.root, r.path.slice(0, plan.root.length))),
    );
    if (equal([...n.path, n.actions.indexOf(r.action)], h.observe))
      matched = true;
    return { board: n.board, path: n.path, action: r.action, hands: r.hands };
  });
  check(
    matched &&
      s.scenarios.every(
        (v) => v.affected === changes[0].hands.length + changes[1].hands.length,
      ),
  );
  return changes;
}
export function describeSensitivity(raw: unknown, expected: TwoStreetPlan) {
  const r = header
    .extend({
      previewId: digest,
      intentId: z.uuid(),
      cost: z.object({
        backend: z.literal("cpu-fp64"),
        estimatedBytes: num.positive(),
        estimatedReaderBytes: num.positive(),
        estimatedArchiveBytes: num.positive(),
        nodes: num.positive(),
        vramBytes: z.literal(0),
      }),
    })
    .parse(raw);
  check(equal(z.object({ plan: z.unknown() }).parse(raw).plan, expected));
  const changes = selection(r),
    mb = (n: number) => Math.ceil(n / 1048576) + " MiB";
  const levels = expected.rule.scenarios
    .map((s) => Math.round(s.scale * 100) + "%")
    .join(" / ");
  const turn = r.observe.length === r.referenceRoot.length + 1;
  function describe(en: boolean) {
    const t = (cn: string, us: string) => (en ? us : cn);
    return [
      r.referenceStudyId.slice(0, 10) + " · " + (r.actor ? "IP" : "OOP"),
      ...changes.map(
        (n) =>
          n.board.join(" ") +
          " · " +
          n.hands.length +
          t(
            " 手 · 下注到 ",
            n.hands.length === 1 ? " hand · Bet to " : " hands · Bet to ",
          ) +
          Number(n.action.slice(7)) / 100 +
          " bb",
      ),
      t(
        "所选组合的下注频率相对减少 ",
        "Reduce selected hands’ bet frequencies by ",
      ) +
        levels +
        t(
          "，移至过牌。两档等权，各取最佳回应。",
          " and shift the difference to check. Equal scenario weights, one best response per scenario.",
        ),
      t("观察 ", "Observe ") + (turn ? t("转牌", "turn") : t("河牌", "river")),
      experimentQuality(r.qualityBasis, t),
      "CPU FP64 · " +
        r.cost.nodes +
        t(" 节点 · 估计内存 ", " nodes · Estimated RAM ") +
        mb(r.cost.estimatedBytes + r.cost.estimatedReaderBytes) +
        t(" · 存档 ", " · Archive ") +
        mb(r.cost.estimatedArchiveBytes),
      t(
        "保存一份对照报告，不改原档",
        "Saves one comparison report and preserves the original study",
      ),
    ].join(" · ");
  }
  return { description: describe(false), descriptionEn: describe(true) };
}

// The lock service runs readOpponentReceipt before job.get. Recheck the
// complete sealed payload before projecting it into the coach's smaller view.
const report = header.extend({
  jobId: z.uuid(),
  evidenceSha256: digest,
  windowBuilds: z.literal(1),
  source: z.object({ evBb: num.array().length(2) }),
  baseline: z.object({ evBb: num.array().length(2) }),
  variants: z.array(z.object({ scale: num, weight: z.literal(1) })).length(2),
  hero: z.object({
    actor: seat,
    path,
    board,
    actions: action.array().min(2).max(256),
    baseBb: num,
    offset: z.literal(0),
    rows: z
      .array(
        z.object({
          combo: hand,
          blocked: z.boolean(),
          reach: num.array().length(2),
          scenarios: z.array(num.array()).length(2),
          actionEvBb: z.array(num.array().nullable()).length(2),
        }),
      )
      .max(24),
  }),
});
export function sensitivityJob(raw: unknown) {
  const envelope = z
    .object({
      jobId: z.uuid(),
      status: z.string(),
      result: z.record(z.string(), z.unknown()).nullish(),
    })
    .safeParse(raw);
  if (!envelope.success || envelope.data.result?.version !== sensitivityVersion)
    return;
  const { jobId, result, status } = envelope.data;
  const { evidenceSha256, ...body } = result;
  check(
    status === "succeeded" &&
      body.jobId === jobId &&
      hash(body) === evidenceSha256,
  );
  const r = report.parse(result),
    changes = selection(r);
  const hero = r.hero,
    n = changes.find((c) => c.path.length === r.observe.length - 1);
  check(
    n &&
      r.actor !== hero.actor &&
      equal(hero.path, r.observe) &&
      equal(n.board, hero.board) &&
      r.variants.every((v, i) => v.scale === r.plan.rule.scenarios[i].scale),
  );
  const rows = hero.rows.map((row) => ({
    combo: row.combo,
    reach: row.reach,
    // The experiment page reports action EV with a local offset. Remove it
    // once to match the centered bb of node-lock/2, including folding.
    scenarios: row.scenarios.map((mix, i) =>
      row.reach[i] > 0 && !row.blocked ? mix : null,
    ),
    actionEvBb: row.actionEvBb.map((values, i) => {
      check(row.reach[i] > 0 ? !!values : values === null);
      return values?.map((v) => v - hero.baseBb) ?? null;
    }),
  }));
  const card = sensitivityCard.parse({
    ...result,
    changes,
    baseBb: r.baseline.evBb[hero.actor],
    sourceBb: r.source.evBb[hero.actor],
    rows,
  });
  if (card.hero.total === rows.length)
    card.variants.forEach(({ observe }, i) => {
      const total = rows.reduce((s, r) => s + r.reach[i], 0);
      check(Math.abs(total - observe.reach) < 1e-8);
      observe.frequencies?.forEach((f, j) =>
        check(
          total > 0 &&
            Math.abs(
              f -
                rows.reduce(
                  (s, r) => s + r.reach[i] * (r.scenarios[i]?.[j] ?? 0),
                  0,
                ) /
                  total,
            ) < 1e-8,
        ),
      );
    });
  return card;
}
export function sensitivityExplanation(p: SensitivityEvidence, en = false) {
  const call = p.hero.actions.indexOf("call");
  const hero = p.hero.actor ? "IP" : "OOP";
  const text = (zh: string, english: string) => (en ? english : zh);
  const verified = [
    (p.actor ? "IP" : "OOP") +
      text(
        " 所选两街组合按档位减少下注，差额移到过牌。固定对手后比较最佳回应。",
        " reduces the selected bets on the turn and river. The removed frequency moves to check. Compare best responses to fixed opponents.",
      ),
    experimentQuality(p.qualityBasis, text),
    hero +
      " · " +
      p.hero.board.join(" ") +
      text(" · 待跟 ", " · To call ") +
      p.hero.callCbb / 100 +
      text(
        " bb。按各档实际到达的范围。",
        " bb. Each range uses its own reach.",
      ),
    ...p.variants.map(
      (v) =>
        Number((v.scale * 100).toPrecision(6)) +
        text("% · 相对基线 ", "% · Change from baseline ") +
        Number(v.deltaBb.toPrecision(6)) +
        text(
          " bb · 同一对手下的适应收益 ",
          " bb · Adaptation gain against that opponent ",
        ) +
        Number(v.exploitBb.toPrecision(6)) +
        " bb · " +
        (v.observe.frequencies
          ? text("跟注 ", "Call ") +
            Number((v.observe.frequencies[call] * 100).toPrecision(6)) +
            "%"
          : text(
              "未到达，不能推断跟注",
              "Unreached. No call frequency can be inferred.",
            )),
    ),
    text(
      "同一原档内的假设对照，不能把两档收益相加或当作真实牌局的失误。",
      "Both scenarios are hypothetical. Do not add gains or use these differences to grade actual play.",
    ),
    text("来源 ", "Study ") +
      p.referenceStudyId.slice(0, 12) +
      text(" · 回执 ", " · receipt ") +
      p.evidenceSha256.slice(0, 12),
  ].join("\n");
  return {
    jobId: p.jobId,
    experiment: p,
    assumptions: null,
    referenceComparison: false,
    verified,
  };
}
