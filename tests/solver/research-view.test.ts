import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { studyQuality } from "../../contracts/study-quality.ts";
import { sharedView } from "../../runtime/research/context.ts";
import { tutor } from "../../runtime/research/tutor.ts";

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
test("local facts make no model request; explicit sends carry no study id, credential or previous question in prompt", async () => {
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
  const ask = tutor(
    async () => ({ facts }),
    () => true,
    async (url, init) => {
      sent.push(new Request(url, init));
      return Response.json({ choices: [{ message: { content: "测试回复" } }] });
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
  assert.deepEqual(await ask(q, signal), {
    ok: true,
    answer: "测试回复",
    facts,
  });
  await ask({ ...q, provider: "deepseek", question: "新问题" }, signal);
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
