import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import {
  outcome,
  validPresentation,
  type Outcome,
} from "../../contracts/research-agent.ts";
import { presentationPlan } from "../../contracts/research-presentation.ts";
import { savedTurn } from "../../contracts/research-notebook.ts";
import { visibleDraft } from "../../runtime/research/agent-draft.ts";
import { embeddedAgent } from "../../runtime/research/embedded.ts";
import { runAgent } from "../../runtime/research/agent-engine.ts";
import {
  extractPresentation,
  presentationRegistry,
} from "../../runtime/research/agent-presentation.ts";
import { theoryRepository } from "../../runtime/research/theory.ts";
import { evidenceCards } from "../../runtime/research/agent-visuals.ts";
import {
  bindEvidence,
  evidenceTrace,
} from "../../runtime/research/evidence.ts";
import {
  restore,
  savedTurns,
  history,
} from "../../src/modules/analysis/agent-history.ts";
import { bbCombo, bbNode } from "./domain-evaluation.ts";

const focus = {
  studyId: bbNode.studyId,
  path: [],
  seat: 0 as const,
  panel: "strategy",
  combo: bbCombo.combo,
};
const node = { ...bbNode, evidence: { ...bbNode.evidence, seat: 0 } };
const combo = { ...bbCombo, node };
const fence = String.fromCharCode(96).repeat(3);
const declaration = (blocks: unknown[]) =>
  "\n\n" +
  fence +
  "asksolver-ui\n" +
  JSON.stringify({ version: 1, blocks }) +
  "\n" +
  fence;
const plan = [{ kind: "evidence", ref: "e1", view: "ev" }];
async function run(blocks: unknown[], withKnowledge = false) {
  const lines: string[] = [];
  const res = Object.assign(new EventEmitter(), {
    writeHead() {},
    write(s: string) {
      lines.push(s);
    },
    end() {},
    destroyed: false,
    writableEnded: false,
  }) as unknown as ServerResponse;
  const db = theoryRepository();
  let requests = 0;
  const agent = embeddedAgent(
    async (name, input, _compute, local) => {
      if (name === "view.current")
        return {
          ok: true,
          data: { focus, revision: local?.revision, node, facts: { combo } },
        };
      if (name === "theory.lookup")
        return {
          ok: true,
          data: db.lookup((input as { topic: "mixing" }).topic),
        };
      if (name === "theory.search") return { ok: true, data: db.search(input) };
      return { ok: false, code: "COMBO_NOT_FOUND", message: "未取得" };
    },
    () => true,
    (q, e, exec, sig) =>
      runAgent(q, e, exec, sig, async (_, init) => {
        requests++;
        const body = JSON.parse(String(init?.body));
        const input = JSON.parse(body.messages.at(-1).content);
        assert.deepEqual(input.evidence.presentationEvidence[0].views, [
          "full",
          "frequency",
          "ev",
        ]);
        const ids =
          input.localTheory?.references.map((r: { id: string }) => r.id) ?? [];
        const spec = withKnowledge
          ? [...blocks, { kind: "knowledge", ids: [ids[0]] }]
          : blocks;
        const text =
          "小注和大注的局部 EV 接近，但不能直接推出修改策略仍安全。\n\n" +
          (withKnowledge
            ? "[旧引用](https://example.invalid/old)（old-id@asksolver-theory/1）\n\n"
            : "") +
          declaration(spec);
        return Response.json({ choices: [{ message: { content: text } }] });
      }),
  );
  try {
    await agent.serve(
      {
        turn: randomUUID(),
        question: withKnowledge
          ? "请查本机教学知识，为什么混合策略？"
          : "只给数字",
        focus,
        history: [],
        config: { provider: "openai", model: "fixture", key: "fixture-no-api" },
      },
      res,
    );
    const result = lines
      .map((s) => JSON.parse(s))
      .find((x) => x.type === "done");
    assert.ok(result, lines.join(""));
    assert.equal(requests, 1);
    return outcome.parse(result.result);
  } finally {
    agent.close();
    db.close();
  }
}

test("real embedded answer compiles model-selected current receipt view and exact local teaching sources in one call", async () => {
  const result = await run(plan, true);
  assert.ok(result.presentation && result.trace && result.visuals);
  assert.ok(
    validPresentation(result.presentation, result.trace, result.visuals),
  );
  assert.equal(result.presentation.plan.blocks[0].kind, "evidence");
  assert.equal(
    result.presentation.visuals[0].receiptSha256,
    result.trace.events[0].receiptSha256,
  );
  assert.ok(result.presentation.knowledge.length > 0);
  assert.ok(
    result.presentation.knowledge.every(
      (k) => k.catalogVersion === "asksolver-theory/5",
    ),
  );
  assert.ok(!result.answer.includes("old-id@asksolver-theory/1"));
  assert.ok(!result.answer.includes("example.invalid"));
  assert.ok(!result.answer.includes("asksolver-ui"));
  assert.ok(result.answer.includes("本机教学参考"));
  assert.ok(!result.explanation?.includes("本机教学参考"));
  assert.deepEqual(
    (
      result.visuals[0] as Extract<
        NonNullable<Outcome["visuals"]>[number],
        { kind: "strategy" }
      >
    ).actionEv,
    bbCombo.actionEv,
  );
  const saved = savedTurn.parse({
    question: "核对",
    answer: result.answer,
    context: result.context,
    source: "fixture",
    snapshot: "公开",
    steps: [],
    visuals: result.visuals,
    trace: result.trace,
    presentation: result.presentation,
    explanation: result.explanation,
  });
  const turn = restore(saved, 1);
  assert.deepEqual(savedTurns([turn])[0].presentation, result.presentation);
  assert.ok(!JSON.stringify(history([turn])).includes("visualIndex"));
});

test("unknown, stale, invalid or arbitrary payload declarations atomically fall back to the existing safe answer/card", async () => {
  for (const blocks of [
    [{ kind: "evidence", ref: "e99", view: "ev" }],
    [{ kind: "evidence", ref: "e1", view: "ev", value: 100 }],
    [{ kind: "knowledge", ids: ["mixing"] }],
    [{ kind: "missing", code: "COMBO_NOT_FOUND" }],
    [
      {
        kind: "evidence",
        ref: "e1",
        view: "full",
        href: "https://example.invalid",
      },
    ],
    [{ kind: "html", html: "<script>alert(1)</script>" }],
  ]) {
    const actual = await run(blocks);
    assert.equal(actual.presentation, undefined);
    assert.ok(actual.visuals?.length);
    assert.ok(actual.answer.includes("局部 EV 接近"));
    assert.ok(!actual.answer.includes("asksolver-ui"));
  }
});

test("registry validates exact turn, trace identity, supported view and same-context parallel read", () => {
  const registry = presentationRegistry(),
    cards = evidenceCards(),
    trace = evidenceTrace(randomUUID());
  const aInput = {
    studyId: node.studyId,
    path: [],
    seat: 0,
    combo: bbCombo.combo,
  };
  const bNode = {
    ...node,
    studyId: "b".repeat(64),
    evidence: { ...node.evidence, studyId: "b".repeat(64) },
  };
  const b = { ...combo, node: bNode };
  const bInput = { ...aInput, studyId: bNode.studyId };
  for (const [q, r] of [
    [aInput, combo],
    [bInput, b],
  ] as const) {
    trace.record(
      "combo.inspect",
      Date.now(),
      { ok: true, data: r },
      bindEvidence("combo.inspect", q, r),
    );
    cards.collect("combo.inspect", r);
    registry.bindVisual(cards.items.at(-1)!, trace.snapshot().events.at(-1));
  }
  const good = registry.compile(
    presentationPlan.parse({
      version: 1,
      blocks: [{ kind: "parallel", refs: ["e1", "e2"] }],
    }),
    trace.snapshot(),
    cards.items,
  );
  assert.ok(good);
  assert.ok(
    !validPresentation(
      { ...good, turn: randomUUID() },
      trace.snapshot(),
      cards.items,
    ),
  );
  assert.ok(
    !validPresentation(
      good,
      trace.snapshot(),
      cards.items.map((v, i) =>
        i === 1 ? { ...v, studyId: "c".repeat(64) } : v,
      ),
    ),
  );
  assert.ok(
    !validPresentation(
      good,
      trace.snapshot(),
      cards.items.map((v, i) =>
        i === 1 ? { ...v, board: ["As", "Ks", "Qs"] } : v,
      ),
    ),
  );
  assert.ok(
    !extractPresentation(
      "answer" +
        declaration([
          { kind: "evidence", ref: "e1", view: "ev", code: "eval()" },
        ]),
    ).plan,
  );
});

test("unfinished declaration is discarded without hiding ordinary conclusion", () => {
  const value = extractPresentation("保留结论。\n" + fence + "asksolver-ui\n{");
  assert.equal(value.plan, undefined);
  assert.equal(value.answer, "保留结论。");
});

test("embedded fallback retains current-turn initial hand only for explicit same-node comparison", async () => {
  const lines: string[] = [];
  const response = Object.assign(new EventEmitter(), {
    writeHead() {},
    write(s: string) {
      lines.push(s);
    },
    end() {},
    destroyed: false,
    writableEnded: false,
  }) as unknown as ServerResponse;
  const alternative = { ...combo, combo: "6s5s" };
  const agent = embeddedAgent(
    async (name, _input, _compute, local) => {
      if (name === "view.current")
        return {
          ok: true,
          data: { focus, revision: local?.revision, node, facts: { combo } },
        };
      if (name === "node.inspect") return { ok: true, data: node };
      if (name === "combo.inspect") return { ok: true, data: alternative };
      return { ok: false, code: "REPORT_UNAVAILABLE", message: "无" };
    },
    () => true,
    async (_q, _e, exec) => {
      assert.ok(
        (
          await exec("combo.inspect", {
            studyId: node.studyId,
            path: [],
            seat: 0,
            combo: alternative.combo,
          })
        ).ok,
      );
      return "两手组合的策略仅为固定后续策略的实际读数。";
    },
  );
  try {
    await agent.serve(
      {
        turn: randomUUID(),
        question: focus.combo + " 和 6s5s 有什么区别？",
        focus,
        history: [],
        config: { provider: "openai", model: "fixture", key: "fixture-no-api" },
      },
      response,
    );
    const result = outcome.parse(
      lines.map((l) => JSON.parse(l)).find((x) => x.type === "done").result,
    );
    assert.equal(result.presentation?.origin, "application");
    assert.equal(result.presentation?.plan.blocks[0].kind, "parallel");
    assert.deepEqual(result.trace?.layoutDecision, {
      model: "absent",
      selected: "application",
    });
    assert.equal(
      result.visuals?.filter((v) => v.kind === "strategy").length,
      2,
    );
  } finally {
    agent.close();
  }
});

test("unlabelled UI payloads never become prose or authorize layout",()=>{
  const data=JSON.stringify({version:1,blocks:[{kind:"evidence",ref:"e2",view:"frequency"}]});
  const prose="先看过牌收益。";
  for(const block of [data,fence+"\n"+data+"\n"+fence,fence+"json\r\n"+data+"\r\n"+fence]){
    const answer=prose+"\n"+block;
    assert.equal(extractPresentation(answer).answer,prose);
    assert.equal(extractPresentation(answer).plan,undefined);
    for(let i=0;i<=answer.length;i++){
      const draft=visibleDraft(answer.slice(0,i),"fixture-credential");
      assert.ok(!draft.includes("version"));
    }
  }
  const example=fence+"json\n"+JSON.stringify({version:1,blocks:[{kind:"paragraph"}]})+"\n"+fence;
  assert.equal(extractPresentation(example).answer,example);
});
