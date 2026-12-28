import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { askAgent } from "../../contracts/research-agent.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";
import { turnBudget } from "../../runtime/research/turn-budget.ts";
import { suitNavigation } from "../../runtime/research/action-coach-coverage.ts";
import {
  currentNumericPlan,
  explicitCurrentNumeric,
  comparedSubjects,
  sameDisplayedNumericScope,
  storedValueCheck,
} from "../../runtime/research/numeric-coach.ts";
const studyId = "a".repeat(64),
  i = { studyId, path: [0, 0, "2c"], seat: 1 as const };
test("display scope distinguishes path, seat and an explicit physical hand while allowing a matrix for the same parent", () => {
  const target = { kind: "combo", combo: "AhKd" } as const;
  assert(sameDisplayedNumericScope(i, target, { ...i, combo: "KdAh" }));
  assert(sameDisplayedNumericScope(i, target, i));
  assert(
    !sameDisplayedNumericScope(i, target, { ...i, seat: 0, combo: "AhKd" }),
  );
  assert(!sameDisplayedNumericScope(i, target, { ...i, combo: "AsKd" }));
  assert(!sameDisplayedNumericScope(i, target, { ...i, path: [0] }));
  assert(
    !sameDisplayedNumericScope(i, target, { ...i, studyId: "b".repeat(64) }),
  );
  assert(!sameDisplayedNumericScope(i, target, { studyId, path: i.path }));
  assert(!sameDisplayedNumericScope(i, target, { ...i, combo: "Ah" }));
});
test("class evidence allows a concrete member, but not another class or seat", () => {
  assert(
    sameDisplayedNumericScope(
      i,
      { kind: "hand", hand: "AKo" },
      { ...i, combo: "KdAh" },
    ),
  );
  assert(
    !sameDisplayedNumericScope(
      i,
      { kind: "hand", hand: "AKo" },
      { ...i, combo: "AdKd" },
    ),
  );
  assert(
    sameDisplayedNumericScope(i, { kind: "range" }, { ...i, combo: "AdKd" }),
  );
  assert(!sameDisplayedNumericScope(i, { kind: "range" }, { ...i, seat: 0 }));
});

test("an explicitly opened suit is distinct from a second named suit and from the previous focus", () => {
  const question = "帮我点开 9♣8♣。我拿 8 是能挡住暗三，可 9♦8♦ 不也一样吗？";
  assert.deepEqual(suitNavigation({question}), {primary:"8c9c", combos:["8c9c","8d9d"]});
  assert.equal(suitNavigation({question:"不要"+question}),undefined);
  assert.equal(suitNavigation({question:"打开 9c8c 和 9d8s"}),undefined);
  assert.equal(suitNavigation({question:"打开 9c8c，打开 9d8d"}),undefined);
  assert.equal(suitNavigation({question,selection:{seat:0,combo:"9s9d"}}),undefined);
});
test("two named hands use one parent and only the legal suited variants", () => {
  const q = askAgent.parse({
    turn:randomUUID(),config:{provider:"compatible",model:"local",key:"",
      endpoint:"http://127.0.0.1:3100/chat/completions",grant:{read:"library",plans:false}},
    question:"我看 89s 就一对八，怎么反而比 99 更敢接？帮我把三种同花的跟注率、权益和跟注 EV 拆开看看，差在哪儿？",
    focus:{...i,panel:"strategy"},history:[],
  });
  const id = {...i,version:"asksolver-harness/1",gameId:"b".repeat(64),contextId:"c".repeat(64),
    rootBoard:["8d","3s","4h"],board:["8d","3s","4h","2c"],actor:1,kind:"decision",
    actions:["fold","call"],scope:"complete-tree",encoding:"raw-average-fp32",evaluatorSha256:null,
    archiveKind:"policy-lossless-1",valueAvailability:"deferred"};
  const evidence={focus:q.focus,node:{...id,harnessIdentity:id}};
  const plan=currentNumericPlan(q,evidence);
  assert.equal(plan?.request.name,"range.analyze");
  assert.deepEqual((plan?.request.input as {groups:{id:string}[]}).groups.map(g=>g.id),
    ["98s","99","9c8c","9h8h","9s8s"]);
  assert(sameDisplayedNumericScope(i,plan!.target,{...i,combo:"8c9c"}));
  assert(!sameDisplayedNumericScope(i,plan!.target,{...i,combo:"8c9d"}));
  assert.equal(currentNumericPlan({...q,question:"OOP "+q.question},evidence),undefined);
  assert.equal(comparedSubjects("99 挡住了哪些比 89s 更差的牌？"),undefined);
  assert.equal(comparedSubjects("跟 33 % 底池的下注，99 更好吗？"),undefined);
  assert.deepEqual(comparedSubjects("比较 9♣8♣ 和 9♦8♦ 的 EV"),{kind:"combos",combos:["8c9c","8d9d"]});
});

test("a call after a named deal does not prefetch the report parent as a decision", () => {
  const q=askAgent.parse({
    turn:randomUUID(), config:{provider:"compatible",model:"local",key:"",
      endpoint:"http://127.0.0.1:3100/chat/completions",grant:{read:"current",plans:false}},
    question:"就拿这张 2♠ 吧。假设我拿 9♦9♠ 跟完转牌，河牌我过牌他全下，帮我打开这里。现在总能直接算赔率了吧？跟注 EV 多少？",
    focus:{studyId,path:[1,1,"Ac",0,2,1],seat:0,panel:"report"},history:[],
  });
  const raw={version:"asksolver-harness/1",studyId,path:q.focus!.path,seat:0,actor:null,actions:[],
    kind:"chance",gameId:"b".repeat(64),contextId:"c".repeat(64),rootBoard:["Qs","8h","4d"],
    board:["Qs","8h","4d","Ac"],scope:"complete-tree",encoding:"raw-average-fp32",
    evaluatorSha256:null,archiveKind:"policy-lossless-1",valueAvailability:"deferred"};
  const evidence={focus:q.focus,node:{...raw,harnessIdentity:raw}};
  assert.equal(explicitCurrentNumeric({...q,question:"这里 9♦9♠ 的当前权益是多少？"},evidence),true);
  assert.equal(explicitCurrentNumeric(q,evidence),false);
  assert.equal(currentNumericPlan(q,evidence),undefined);
  const decision={...raw,kind:"decision",actor:0,actions:["fold","call"]};
  assert.equal(explicitCurrentNumeric(q,{...evidence,node:{...decision,harnessIdentity:decision}}),true);
});

test("failed EQ never replays history or a provider draft as evidence", async () => {
  const q = askAgent.parse({
    turn: randomUUID(),
    config: {
      provider: "compatible",
      model: "local",
      key: "",
      endpoint: "http://127.0.0.1:3100/chat/completions",
      grant:{read:"library",plans:false},
    },
    question: "What is the exact EQ for this hand?",
    uiLocale: "en",
    focus: { ...i, panel: "strategy", combo: "AhKd" },
    history: [{ question: "Earlier hand?", answer: "EQ 91.873%", context: "" }],
    digest: "Prior hint: EQ 91.873%",
  });
  const id = {
    ...i,
    version: "asksolver-harness/1",
    gameId: "b".repeat(64),
    contextId: "c".repeat(64),
    rootBoard: ["8d", "3s", "4h"],
    board: ["8d", "3s", "4h", "2c"],
    actor: 1,
    kind: "decision",
    actions: ["check", "bet-to:500"],
    scope: "complete-tree",
    encoding: "raw-average-fp32",
    evaluatorSha256: null,
    archiveKind: "policy-lossless-1",
    valueAvailability: "deferred",
  };
  const evidence = { focus: q.focus, node: { ...id, harnessIdentity: id } };
  const calls: string[] = [],
    drafts: string[] = [];
  const budget = turnBudget(q.config, q.question);
  let body = "";
  const answer = await runAgent(
    q,
    evidence,
    async (name) => {
      calls.push(name);
      return {
        ok: false,
        code: "POLICY_EQUITY_UNAVAILABLE",
        message: "Unavailable",
      };
    },
    new AbortController().signal,
    async (_, init) => {
      body = String(init?.body);
      const content =
        "EQ 91.873% carried over from the previous selection, without verification.";
      const frames = [
        { delta: { content }, finish_reason: null },
        { delta: {}, finish_reason: "stop" },
      ];
      return new Response(
        frames
          .map(
            (f) =>
              "data: " +
              JSON.stringify({ choices: [{ index: 0, ...f }] }) +
              "\n\n",
          )
          .join("") + "data: [DONE]\n\n",
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
    budget,
    undefined,
    undefined,
    (text) => drafts.push(text),
  );
  assert.deepEqual(calls, ["range.equity"]);
  assert.match(body, /Earlier hand/);
  assert.doesNotMatch(body, /91\.873/);
  assert.deepEqual(drafts, []);
  assert.match(answer, /Evidence limitation/);
  assert.doesNotMatch(answer, /91\.873/);
  assert.deepEqual(budget.receipt().providerFinishes, ["stop"]);
  assert.deepEqual(budget.receipt().missingEvidence, [
    "NUMERIC_EQUITY_UNAVAILABLE",
  ]);

  const stored = {
    ...id,
    archiveKind: "legacy-valued",
    valueAvailability: "stored-deferred",
  };
  const guard = storedValueCheck(q, {
    ...evidence,
    node: { ...id, harnessIdentity: stored },
  });
  assert(guard);
  const row = {
    seat: 1,
    combo: "KdAh",
    jointMass: 1,
    ev: null,
    eq: 0,
    node: {
      harnessIdentity: { ...stored, valueAvailability: "archived-ready" },
    },
  };
  assert(guard.accepts("combo.inspect", row));
  assert(!guard.accepts("combo.inspect", { ...row, eq: null }));
  assert(!guard.accepts("combo.inspect", { ...row, combo: "KcAh" }));
  assert(
    !guard.accepts("combo.inspect", {
      ...row,
      node: { harnessIdentity: stored },
    }),
  );
});
