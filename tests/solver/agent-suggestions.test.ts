import { test } from "node:test";
import assert from "node:assert/strict";
import type { Outcome } from "../../contracts/research-agent";
import { ledgerFacts } from "../../contracts/research-ledger";
import type { Focus } from "../../src/modules/analysis/research-focus";
import {
  suggestedPrompts,
  suggestionScope,
  visibleSuggestions,
  type SuggestionFacts,
} from "../../src/modules/analysis/prompt-suggestions";

const focus: Focus = {
  studyId: "a".repeat(64),
  path: [],
  seat: 0,
  panel: "strategy",
  combo: "7h7d",
  hand: "77",
};
const facts: SuggestionFacts = {
  board: ["9c", "6s", "2d"],
  actor: 0,
  actions: ["check", "bet-to:743", "bet-to:1688"],
  frequencies: [0.25, 0.4, 0.35],
  hand: { frequencies: [0.4, 0.2, 0.4], jointMass: 0.2 },
  combo: {
    strategy: [0.2, 0.4, 0.4],
    actionEv: [14.0, 14.1, 14.2],
    eq: 0.64,
    ev: 14.1,
    jointMass: 0.01,
    blocked: false,
  },
};
const ids = (items: ReturnType<typeof suggestedPrompts>) =>
  items.map((p) => p.id);

test("a near-check suggests betting candidates, and only a verified bet-call line suggests barreling", () => {
  const here = { ...focus, path: [2, 1, "Td"] };
  const ledger = ledgerFacts.parse({
    version: 1,
    status: "verified",
    potBb: 24,
    actor: 0,
    streetCommitmentsBb: null,
    cumulativeStudyCommitmentsBb: null,
    remainingStacksBb: null,
    effectiveRemainingBb: null,
    currentRemainingStackToPot: null,
    streetStartSpr: null,
    outstandingBb: null,
    callCostBb: null,
    history: [
      { kind: "action", actor: 0, action: "bet-to:500", index: 2 },
      { kind: "action", actor: 1, action: "call", index: 1 },
      { kind: "deal", card: "Td" },
    ],
    actions: [],
    basis: "study-relative-commitments; actual-node-menu; no-new-solve",
  });
  const spot = {
    ...facts,
    board: [...facts.board, "Td"],
    ledgerFacts: ledger,
    combo: { ...facts.combo!, strategy: [0.997, 0.001, 0.002] },
  };
  for (const locale of ["zh-CN", "en"] as const) {
    const prompts = suggestedPrompts({ locale, focus: here, facts: spot });
    assert.equal(prompts[0].id, "second-barrel");
    assert.match(prompts[0].prompt, /整个范围|whole range/);
    assert.doesNotMatch(prompts.map((p) => p.label).join(" "), /混合|mix/);
    assert.equal(
      suggestedPrompts({
        locale,
        focus: here,
        facts: { ...spot, ledgerFacts: undefined },
      })[0].id,
      "bet-candidates",
    );
    assert.equal(
      suggestedPrompts({
        locale,
        focus: { ...here, path: [1, 2, "Td"] },
        facts: spot,
      })[0].id,
      "bet-candidates",
    );
    for (const changed of [
      { actor: 1 as const },
      { frequencies: [1, 0, 0] },
      { combo: { ...spot.combo, blocked: true } },
      { combo: { ...spot.combo, strategy: [0.999, 0.5, 0.5] } },
      { combo: { ...spot.combo, strategy: [0.2, 0.5, 0.3] } },
    ])
      assert(
        !ids(
          suggestedPrompts({
            locale,
            focus: here,
            facts: { ...spot, ...changed },
          }),
        ).includes("second-barrel"),
      );
  }
});

test("prompt suggestions use only the current verified board and action evidence, never stale or unavailable combinations", () => {
  const generic = suggestedPrompts({ focus: null });
  assert.equal(generic.length, 3);
  assert(
    !generic.some((p) => p.prompt.includes("9♣") || p.prompt.includes("7♥")),
  );
  const loading = suggestedPrompts({ focus });
  assert.deepEqual(ids(loading), ["verify-node", "study-path"]);
  const current = suggestedPrompts({ focus, facts });
  assert.deepEqual(ids(current), ["combo-motive", "combo-ev", "next-street"]);
  assert(current[0].prompt.includes("9♣ 6♠ 2♦"));
  assert(current[0].prompt.includes("7♥7♦"));
  assert(current[2].label.includes("转牌"));
  const blocked = suggestedPrompts({
    focus,
    facts: { ...facts, combo: { ...facts.combo!, blocked: true } },
  });
  assert(!blocked.some((p) => p.prompt.includes("7♥7♦")));
  const otherSeat = suggestedPrompts({ focus, facts: { ...facts, actor: 1 } });
  assert(!ids(otherSeat).includes("combo-motive"));
  const noEv = suggestedPrompts({
    focus,
    facts: { ...facts, combo: { ...facts.combo!, actionEv: null } },
  });
  assert(!ids(noEv).includes("combo-ev"));
  const noReach = suggestedPrompts({
    focus,
    facts: { ...facts, combo: { ...facts.combo!, jointMass: 0 } },
  });
  assert(!ids(noReach).includes("combo-motive"));
  const turn = suggestedPrompts({
    focus,
    facts: { ...facts, board: [...facts.board, "Ah"] },
  });
  assert(turn.some((p) => p.id === "next-street" && p.label.includes("河牌")));
  const river = suggestedPrompts({
    focus,
    facts: { ...facts, board: [...facts.board, "Ah", "8c"] },
  });
  assert(!ids(river).includes("next-street"));
});

test("chance follow-up uses a paired checked receipt belonging to the same current board and node", () => {
  const chance: Outcome = {
    answer: "已读公共牌概率。",
    context: "",
    visuals: [
      {
        kind: "chance",
        studyId: focus.studyId,
        path: [],
        board: facts.board,
        cards: [
          { card: "2c", probability: 0.0221 },
          { card: "Ah", probability: 0.01655 },
        ],
      },
    ],
    trace: {
      version: 1,
      turn: "11111111-1111-4111-8111-111111111111",
      events: [
        {
          seq: 1,
          operation: "chance.report",
          status: "ok",
          references: [{ studyId: focus.studyId, path: [] }],
          receiptSha256: "b".repeat(64),
          durationMs: 5,
        },
      ],
    },
  };
  const args = {
    focus,
    facts: { ...facts, actor: null as null, actions: [], frequencies: null },
    previous: { question: "公共牌报告", outcome: chance },
  };
  const items = suggestedPrompts(args);
  assert.equal(items[0].id, "chance-pair");
  assert(items[0].prompt.includes("2♣ 和 A♥"));
  assert(!items[0].prompt.includes("2.21"));
  const moved = suggestedPrompts({ ...args, focus: { ...focus, path: [1] } });
  assert(!ids(moved).includes("chance-pair"));
  const differentBoard = suggestedPrompts({
    ...args,
    facts: { ...args.facts, board: ["9c", "6s", "3d"] },
  });
  assert(!ids(differentBoard).includes("chance-pair"));
  const missing = suggestedPrompts({
    ...args,
    previous: {
      question: "公共牌报告",
      outcome: { ...chance, trace: undefined },
    },
  });
  assert(!ids(missing).includes("chance-pair"));
});

test("draft completion is a literal opt-in extension, and a user attachment is never assumed to be a solved node", () => {
  const items = suggestedPrompts({ focus: null });
  assert.equal(visibleSuggestions(items, "").length, 3);
  assert.equal(visibleSuggestions(items, "我自己输入的内容").length, 0);
  assert.equal(visibleSuggestions(items, "English draft").length, 0);
  assert.equal(visibleSuggestions(items, "为什么").length, 1);
  const prefix = "为什么同一手牌";
  assert.equal(
    visibleSuggestions(items, prefix)[0].prompt.startsWith(prefix),
    true,
  );
  assert.equal(visibleSuggestions(items, prefix + "\n").length, 0);
  const attached = suggestedPrompts({
    focus,
    facts,
    attachment: { seat: 1, combo: "AsKd" },
  });
  assert.deepEqual(ids(attached), ["confirm-spot", "choose-range"]);
  assert(
    !attached.some((p) => p.prompt.includes("9♣") || p.prompt.includes("7♥")),
  );
  const next = suggestedPrompts({
    focus: null,
    previous: {
      question: "解释概念",
      outcome: { answer: "说明", context: "" },
    },
  });
  assert.deepEqual(ids(next), ["next-study", "limits"]);
});

test("a completed flop question cannot hide river follow-ups after navigating to A♥ turn", () => {
  const question = "哪些转牌会改变双方策略？";
  const turnFocus = { ...focus, path: [0, 0, "Ah"] };
  const turnFacts = { ...facts, board: [...facts.board, "Ah"] };
  const suggestions = suggestedPrompts({
    focus: turnFocus,
    facts: turnFacts,
    previous: { question, scope: suggestionScope(focus, facts.board) },
  });
  assert.equal(
    suggestions.find((p) => p.id === "next-street")?.label,
    "哪些河牌值得关注？",
  );
});

test("question deduplication applies to the same target, node and selection only", () => {
  const previous = {
    question: "哪些转牌会改变双方策略？",
    scope: suggestionScope(focus, facts.board),
  };
  const canAsk = (f: Focus, prev: { question: string; scope?: string }) =>
    ids(suggestedPrompts({ focus: f, facts, previous: prev })).includes(
      "next-street",
    );
  assert.equal(canAsk(focus, previous), false);
  assert.equal(canAsk({ ...focus, panel: "range" }, previous), false);
  assert.equal(canAsk({ ...focus, path: [1] }, previous), true);
  assert.equal(canAsk({ ...focus, combo: "7c7d" }, previous), true);
  assert.equal(canAsk({ ...focus, studyId: "b".repeat(64) }, previous), true);
  assert.equal(canAsk(focus, { question: previous.question }), true);
  assert.equal(
    canAsk(focus, { ...previous, question: "转牌前，哪些手牌该下大注？" }),
    true,
  );
  const selected = { seat: 0 as const, combo: "AcAd" };
  const samePrompt = suggestedPrompts({ focus, facts, attachment: selected })[0]
    .prompt;
  const prior = {
    question: samePrompt,
    scope: suggestionScope(focus, facts.board, selected),
  };
  assert(
    !ids(
      suggestedPrompts({ focus, facts, attachment: selected, previous: prior }),
    ).includes("confirm-spot"),
  );
  assert(
    ids(
      suggestedPrompts({
        focus,
        facts,
        attachment: { ...selected, combo: "AsAh" },
        previous: prior,
      }),
    ).includes("confirm-spot"),
  );
});

test("English suggestions retain the Chinese menu's evidence eligibility and send an editable English question", () => {
  const left = suggestedPrompts({ focus, facts, locale: "zh-CN" }),
    right = suggestedPrompts({ focus, facts, locale: "en" });
  assert.deepEqual(ids(left), ids(right));
  assert.match(right[0].prompt, /9♣ 6♠ 2♦/);
  assert.match(right[0].prompt, /7♥7♦/);
  assert.doesNotMatch(
    right.map((x) => x.label + x.prompt).join(""),
    /[\u3400-\u9fff]/u,
  );
  const blocked = suggestedPrompts({
    focus,
    locale: "en",
    facts: { ...facts, combo: { ...facts.combo!, blocked: true } },
  });
  assert(!ids(blocked).includes("combo-motive"));
});
