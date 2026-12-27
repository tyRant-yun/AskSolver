import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement as el, type ReactNode } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import type { ArchivedStudyView } from "../../contracts/solver/offline-turn-source.ts";
import type { PairedPreview } from "../../contracts/research-paired-report.ts";
import { setProductLocale } from "../../src/i18n/product-locale.ts";
import { setProbabilityUnit } from "../../src/modules/analysis/probability-display.ts";
import { guidance, type HelpTopic } from "../../src/modules/analysis/constraints/lock-guidance.ts";
import { lockRate, shiftedRate } from "../../src/modules/analysis/constraints/lock-rates.ts";
import {
  applyPoint, bookmark, initialSheet, makePairedPlan,
} from "../../src/modules/analysis/constraints/paired-model.ts";

const css = registerHooks({
  load(url, context, next) {
    return url.endsWith(".css")
      ? { format: "module", source: "export default {}", shortCircuit: true }
      : next(url, context);
  },
});
const { LockHelp, LockHelpPanel, LockGuideBody, HelpButton, LockNotice } =
  await import("../../src/modules/analysis/constraints/LockHelp.tsx");
const { LockEditor, initialDraft, planFor } =
  await import("../../src/modules/analysis/constraints/LockEditor.tsx");
const { PairedEditor, Preflight } =
  await import("../../src/modules/analysis/constraints/PairedEditor.tsx");
css.deregister();

const actions = ["check", "bet-to:5000"];
const frequencies = [.3475, .6525];
const studyId = "a".repeat(64), policySha256 = "b".repeat(64);
const view = {
  identity: studyId, actor: 0, player: 0, publicBoard: ["Jc", "7d", "3s", "8d", "2c"],
  kind: "decision", potBb: 100, path: [], steps: [],
  study: {
    scope: "complete-tree", path: [], actions, absoluteReach: .25,
    lockReference: { policy: "exact", encoding: "raw-average-fp32", sourcePolicySha256: policySha256 },
  },
  menu: frequencies.map((frequency, index) => ({ index, frequency })),
  rows: [{ combo: "QcQh", hand: "QQ", allocation: frequencies, compatibleMass: 1, conditionalProbability: 1 }],
} as unknown as ArchivedStudyView;
const draft = { ...initialDraft(view), action: actions[1], delta: "-10", rounds: "80" };
const noop = () => {};
const panel = (...contents: ReactNode[]) => render(el(LockHelp, { children:
  el("div", null, el(LockHelpPanel), ...contents) }));
const text = (topic: HelpTopic) => render(el(LockGuideBody, { topic })).replace(/<[^>]+>/g, " ");

test("river practice gives the real 80-iteration aggregate plan without overwriting an edit", async () => {
  await setProductLocale("zh-CN");
  setProbabilityUnit("‰");
  try {
    const plan = planFor(view, draft);
    assert.deepEqual(plan, {
      studyId, path: [], root: [], mode: "equilibrium", rounds: 80,
      rule: { kind: "aggregate", action: "bet-to:5000", deltaPp: -10 },
    });
    const guide = text("guide");
    for (const value of ["100 bb", "OOP", "50 bb", "65.25%", "55.25%", "58.725%", "80", "预览约束", "提交实验"])
      assert.ok(guide.includes(value), value);
    assert.equal(shiftedRate(.6525, "-10"), .5525);
    assert.equal(lockRate(shiftedRate(.6525, "-10.002"), true), "55.248%");
    assert.equal(lockRate(shiftedRate(.6525, "34.75")), "100%");
    assert.equal(lockRate(shiftedRate(.6525, "-65.25")), "0%");
    assert.equal(lockRate(shiftedRate(.6525, "34.751")), "—");
    assert.equal(shiftedRate(.6525, ""), null);
    const edit = (delta: string) => panel(el(HelpButton, { topic: "guide" }),
      el(LockEditor, { view, draft: { ...draft, delta }, change: noop, busy: false }));
    const html = edit("-10");
    assert.match(html, /65\.25%/);
    assert.match(html, /55\.25%/);
    assert.match(html, /value="-10"/);
    assert.match(html, /value="80"/);
    assert.doesNotMatch(html, /练习调整|652\.5‰/);
    assert.match(edit("-0.001"), /65\.249%/);
    assert.match(edit("-10.002"), /55\.248%/);
    assert.match(edit("-80"), /role="alert">请调整百分点/);
    for (const name of ["操作说明", "锁定规则", "观察根", "求解方式", "目标动作", "调整（百分点）", "轮数", "预览与预算"])
      assert.ok(html.includes('aria-label="' + name + (name === "操作说明" ? "" : "说明") + '"'), name);
    const id = html.match(/<section[^>]+hidden=""[^>]+id="([^"]+)"/)?.[1];
    assert.ok(id);
    assert.equal(html.match(/aria-expanded="false"/g)?.length, 8);
    assert.equal(html.split('aria-controls="' + id + '"').length - 1, 8);
    assert.deepEqual(planFor(view, draft), plan);
  } finally {
    setProbabilityUnit("%");
  }
});

test("paired percentages, reach units, manual and EV-only help follow their own controls", async () => {
  await setProductLocale("en");
  setProbabilityUnit("‰");
  try {
    const sheet = applyPoint(initialSheet(), { ...bookmark(view), actor: 0, actions, live: ["QcQh"] },
      ["QcQh"], { "bet-to:5000": "55.248" });
    const settings = { studyId, policySha256, root: [], mode: "equilibrium" as const, rounds: "80", target: "0.01" };
    const plan = makePairedPlan(sheet, settings);
    assert.deepEqual(plan.rule, { kind: "manual", rows: { QcQh: { "bet-to:5000": .55248 } } });
    const editor = panel(el(HelpButton, { topic: "paired" }), el(PairedEditor, {
      anchor: view, sheet, settings, dirty: false, change: noop, mark: noop, undo: noop, canUndo: true, setup: noop,
    }));
    for (const name of ["Guide", "Physical hands help", "Method help", "Per-hand frequencies help",
      "Observation root help", "Rounds per run help", "Target % of pot help", "Observations help", "Check cost help"])
      assert.ok(editor.includes('aria-label="' + name + '"'), name);
    for (const rate of ["55.248%", "65.25%", "250‰"]) assert.ok(editor.includes(rate), rate);
    assert.match(text("paired"), /final 55\.25%/);
    const preview = {
      plan, mode: plan.mode, actor: 0, rootBoard: view.publicBoard, rootPotCbb: 10000, effectiveStackCbb: 5000,
      referenceRoot: [], referencePolicySha256: policySha256, engineCommit: "c".repeat(40), targetPctPot: .01,
      cost: { nodes: 4, pairCells: 12, rounds: 80, estimatedBytes: 4096, estimatedReaderBytes: 2048, estimatedArchiveBytes: 1024 },
      constraints: [{ actor: 0, path: [], board: view.publicBoard, actions, referenceReach: .25, affectedMass: .75,
        rows: [{ combo: "QcQh", reference: frequencies, fixed: [.44752, .55248] }] }],
    } as unknown as PairedPreview;
    const html = panel(el(Preflight, { review: preview }));
    for (const rate of ["55.248%", "65.25%", "250‰", "750‰"]) assert.ok(html.includes(rate), rate);
    const rules = (kind: "ev" | "manual") => panel(el(LockEditor, {
      view, draft: { ...draft, kind, mode: "response" }, change: noop, busy: false,
    }));
    assert.match(rules("ev"), /Temperature help/);
    assert.doesNotMatch(rules("manual"), /Temperature help|Change \(pp\) help/);
    assert.match(rules("manual"), /Per-hand frequencies help/);
    assert.match(text("mode"), /best responses/);
  } finally {
    setProbabilityUnit("%");
  }
});

test("a refusal keeps all lines, uses scope-aware guidance and preserves the submitted plan", async () => {
  for (const locale of ["zh-CN", "en"] as const) {
    await setProductLocale(locale);
    const reason = locale === "en" ? "Reader memory" : "读档内存";
    const error = reason + "\n300 MiB > 256 MiB";
    const before = planFor(view, draft);
    const notice = panel(el(LockNotice, { error }));
    assert.ok(notice.includes(reason + "\n300 MiB &gt; 256 MiB"));
    assert.ok(notice.includes(locale === "en" ? "What to do" : "如何处理"));
    assert.match(text("rejected"), /减少轮数无效|Fewer rounds cannot fix/);
    assert.match(text("reconnect"), /原请求|original request/);
    assert.deepEqual(planFor(view, draft), before);
    for (const topic of Object.keys(guidance) as HelpTopic[]) {
      const copy = text(topic);
      assert.ok(copy.trim(), topic);
      assert.equal(/\p{Script=Han}/u.test(copy), locale === "zh-CN", topic);
    }
  }
});
