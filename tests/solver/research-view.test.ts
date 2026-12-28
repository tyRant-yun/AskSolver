import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { studyQuality } from "../../contracts/study-quality.ts";
import { sharedView } from "../../runtime/research/context.ts";
import { tutor } from "../../runtime/research/tutor.ts";
import { theoryRepository } from "../../runtime/research/theory.ts";
import {
  knowledgeReference,
  theoryTopic,
} from "../../contracts/research-knowledge.ts";

test("physical score, archive audit and training progress remain distinct", () => {
  assert.equal(
    studyQuality(
      {
        audited: false,
        scoreSource: "physical",
        targetMet: true,
        halfCbb: 10.963047004,
      },
      2250,
    ),
    "物理复验 · 已达目标 · 半 NashConv 0.487%",
  );
  assert.equal(
    studyQuality(
      { audited: true, scoreSource: "training", targetMet: false },
      2250,
    ),
    "训练 · 未达目标",
  );
  assert.equal(
    studyQuality(
      { audited: true, scoreSource: "physical", targetMet: null },
      2250,
    ),
    "存档已复核",
  );
});

const focus = {
  studyId: "a".repeat(64),
  seat: 0 as const,
  path: [0, 0, "7s"],
  panel: "strategy",
  combo: "7h7d",
  hand: "77",
};
test("returning to the same selection between samples still invalidates the previous read", async () => {
  const share = sharedView();
  const entry = share.desktop({action:"start"},true);
  assert("lease" in entry);
  const send = (sequence:number)=>share.desktop({action:"update",lease:entry.lease,focus,sequence},true);
  const old = share.current(async()=>({}));
  send(1);
  await tick();
  send(3);
  await assert.rejects(old,{code:"VIEW_UNAVAILABLE"});
  assert.equal(send(2).ok,false);
  const fresh = share.current(async()=>({}));
  send(3);
  await tick();
  send(3);
  assert.deepEqual((await fresh).focus,focus);
});
test("context is opt-in, requires fresh samples, rejects mid-read changes and expires", async () => {
  let clock = 0;
  const share = sharedView(() => clock);
  const read = async () => ({ ok: true });
  const start = { action: "start" };
  assert.equal(share.desktop(start, false).ok, false);
  await assert.rejects(share.current(read), { code: "VIEW_UNAVAILABLE" });
  const entry = share.desktop(start, true);
  assert("lease" in entry);
  const lease = entry.lease;
  const pulse = (value: typeof focus | null) =>
    share.desktop({ action: "update", lease, focus: value }, true);
  assert(!share.desktop(start, true).ok);
  const current = share.current(read);
  pulse(focus);
  await tick();
  pulse(focus);
  const shown = await current;
  assert.deepEqual(shown.focus, focus);
  assert(!JSON.stringify(shown).includes(String(lease)));
  const changing = share.current(read);
  pulse(focus);
  await tick();
  pulse({ ...focus, combo: "7c7d" });
  await assert.rejects(changing, { code: "VIEW_UNAVAILABLE" });
  // A late archive read is still obsolete if the user visited B and returned to A.
  let finish!: () => void;
  const pending = share.current(async () => {
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
    return { result: "old A" };
  });
  pulse(focus);
  await tick();
  pulse({ ...focus, studyId: "b".repeat(64) });
  pulse(focus);
  finish();
  await assert.rejects(pending, { code: "VIEW_UNAVAILABLE" });
  const loading = share.current(read);
  pulse(null);
  await assert.rejects(loading, { code: "VIEW_UNAVAILABLE" });
  const stopping = share.current(read);
  share.desktop({ action: "stop", lease }, true);
  await assert.rejects(stopping, { code: "VIEW_UNAVAILABLE" });
  assert(!pulse(focus).ok);
  assert(share.desktop(start, true).ok);
  clock = 4001;
  await assert.rejects(share.current(read), { code: "VIEW_UNAVAILABLE" });
});
test("local facts make no model request; explicit sends carry no study id, credential or previous question in prompt", async (t) => {
  const signal = new AbortController().signal;
  const facts = {
    board: ["9c", "6s", "2d", "7s"],
    actor: 0 as const,
    potBb: 22.5,
    actions: ["check"],
    frequencies: [1],
    line: ["过牌", "过牌", "发牌 7s"],
    quality: "测试",
  };
  const sent: Request[] = [];
  const knowledge = theoryRepository();
  t.after(() => knowledge.close());
  const lookups: string[] = [];
  const ask = tutor(
    async () => ({ facts }),
    () => true,
    async (url, init) => {
      sent.push(new Request(url, init));
      return Response.json({ choices: [{ message: { content: "测试回复" } }] });
    },
    async (name, input) => {
      lookups.push(name);
      return {
        ok: true,
        data:
          name === "theory.lookup"
            ? knowledge.lookup(
                theoryTopic.parse((input as { topic: unknown }).topic),
              )
            : knowledge.search(input),
      };
    },
  );
  const q = {
    focus,
    question: "为什么这里要这么打",
    provider: "openai",
    model: "model",
    key: "test-secret",
  };
  assert.deepEqual(await ask({ focus }, signal), { ok: true, facts });
  assert.equal(
    (await ask({ ...q, provider: "http://localhost" }, signal)).ok,
    false,
  );
  assert.equal(sent.length, 0);
  assert.equal(lookups.length, 0);
  const answer = await ask(q, signal);
  assert.equal(sent.length, 1);
  assert.ok(lookups.length > 0);
  const payload = JSON.parse(
    JSON.parse(await sent[0].clone().text()).messages.at(-1).content,
  );
  assert.equal(payload.localTheory.status, "retrieved");
  const references = knowledgeReference
    .array()
    .min(1)
    .parse(payload.localTheory.references);
  for (const r of references) {
    // Every item included in the prompt is an exact retrievable catalog entry.
    const fetched = knowledge.search({
      reference: {
        id: r.id,
        catalogVersion: r.catalogVersion,
        entrySha256: r.entrySha256,
      },
    });
    assert.deepEqual(fetched.results, [r]);
  }
  assert.deepEqual(answer, {
    ok: true,
    answer:
      "测试回复" +
      "\n\n" +
      "本机教学参考（非本档求解实测）：" +
      references
        .map(
          (r) =>
            "[" +
            r.title +
            "](" +
            r.source.url +
            ")" +
            "（" +
            r.id +
            "@" +
            r.catalogVersion +
            "）",
        )
        .join("；"),
    facts,
  });
  const beforeSecond = lookups.length;
  const second = await ask(
    { ...q, provider: "deepseek", question: "新问题" },
    signal,
  );
  assert.deepEqual(second, { ok: true, answer: "测试回复", facts });
  assert.equal(lookups.length, beforeSecond);
  assert.deepEqual(
    sent.map((r) => new URL(r.url).host),
    ["api.openai.com", "api.deepseek.com"],
  );
  for (const r of sent) {
    assert.equal(r.redirect, "error");
    assert.equal(r.headers.get("authorization"), "Bearer test-secret");
    const prompt = await r.text();
    assert(!prompt.includes(q.key) && !prompt.includes(focus.studyId));
    assert(prompt.includes("7h7d") && prompt.includes("7s"));
    if (r === sent[1]) assert(!prompt.includes(q.question));
  }
});
