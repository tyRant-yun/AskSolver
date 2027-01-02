import test from "node:test";
import assert from "node:assert/strict";
import { requestedGroupValues, valuePolicy } from "../../runtime/research/coach-value-policy.ts";
import { namesLaterStreet, requestedNumeric } from "../../runtime/research/numeric-coach.ts";

test("group values are an output requirement only for explicit group questions",()=>{
  const required=(q:string)=>requestedGroupValues(q,valuePolicy(q));
  assert.deepEqual(required("各组的EV和权益是多少？"), {ev:true,eq:true});
  assert.deepEqual(required("Show equity for each group."), {ev:false,eq:true});
  for (const q of ["只看分组频率，不要读取EV和EQ", "只查每组下注频率。必要时看组内 EV。", "比较分组下注频率，举例给一手牌的EQ。", "不用查各组EV"]) {
    assert.deepEqual(required(q),{ev:false,eq:false},q);
  }
});

test("a future board does not prefetch or require EV at the current street",()=>{
  assert.ok(namesLaterStreet("转牌A♣，我这手7♠7♥的EV构成",3));
  assert.ok(namesLaterStreet("河牌发了Td后",4));
  assert.ok(!namesLaterStreet("转牌A♣，我这手7♠7♥的EV构成",4));
  assert.ok(!namesLaterStreet("过牌以后转牌怎么办？先看看这里的EV",3));
});

test("frequency is the first answer, not a permission switch", () => {
  for (const q of [
    "这里这手牌过牌频率多少？",
    "为什么在这里混合？",
    "How often should I bet this hand? Explain the mix.",
    "我把频率理解成胜率了，为什么不对？",
  ]) {
    const r = valuePolicy(q);
    assert.equal(r.ev.access, "on-demand", q);
    assert.equal(r.ev.show, true, q);
  }
  for (const q of [
    "这里跟注频率多少？必要时看 EV 解释。",
    "Why does this hand mix? Check EV if useful.",
    "只回答频率",
    "只展示频率，不用列 EV",
    "Give only the frequencies, no EV in the answer.",
    "Freq only. Do not display EV.",
    "Why mix? Don't show expected value.",
    "我只想看频率，别展示EV和EQ。",
  ])
    assert.equal(requestedNumeric(q), undefined, q);
});

test("output choice, existing receipts and a full read ban are independent", () => {
  for (const q of [
    "只回答频率。",
    "不展示 EV。",
    "解释这手的混频，不展示 EV。",
    "Only answer the frequency.",
    "只回答下注频率。",
    "Only show me the check frequency.",
    "只说策略频率，不展示 EV",
    "只看策略",
    "只给频率，可查 EV",
    "请解释这里的混合，别列出动作 EV。",
    "EV 不要显示。",
    "Just the frequencies, please.",
    "Give only the frequencies.",
    "Frequency only, you can use expected value internally.",
    "Do not include EV in the answer.",
    "No need to show the EV.",
  ]) {
    const r = valuePolicy(q);
    assert.equal(r.ev.access, "on-demand", q);
    assert.equal(r.ev.show, false, q);
  }
  for (const q of [
    "频率是多少？不要计算 EV。",
    "不算 EV，只看跟注。",
    "不计算 EV。",
    "请勿计算 EV。", "我不想计算 EV。", "请勿重算 EV。",
    "EV 别重算，可读缓存。",
    "只读已有的 EV。",
    "Do not calculate EV.",
    "Don't run a new EV calculation.",
    "Avoid computing expected value.",
    "Use cached EV only.",
    "No new EV calculations.",
  ]) {
    const r = valuePolicy(q);
    assert.equal(r.ev.access, "existing", q);
    assert.equal(r.eq.access, "on-demand", q);
  }
  for (const q of [
    "禁止读取 EV",
    "请勿读取 EV。", "不要用 EV。", "请勿使用 EV。", "我不想查 EV。",
    "别查动作 EV，缓存里的也别用。",
    "EV 不能查，查权益就好。",
    "不要用已有 EV",
    "不读取 EV。",
    "Never read EV, even from cache.",
    "Don't fetch cached EV.",
    "Do not access expected value.",
    "No reading EV.",
    "Do not use any EV data.",
  ]) {
    const r = valuePolicy(q);
    assert.equal(r.ev.access, "none", q);
    assert.equal(r.ev.show, false, q);
    assert.equal(r.eq.access, "on-demand", q);
  }
});

test("metric, output and compute instructions apply to the requested lane", () => {
  const a = valuePolicy("禁止读取 EV 和 EQ，告诉我下注频率。");
  assert.equal(a.ev.access, "none");
  assert.equal(a.eq.access, "none");
  const b = valuePolicy("查权益，不算 EV。");
  assert.equal(b.ev.access, "existing");
  assert.equal(b.eq.show, true);
  assert.equal(requestedNumeric("查权益，不算 EV。")?.metric, "equity");
  assert.equal(requestedNumeric("我只看已有的 EV，不要重算。")?.metric, "ev");
  assert.equal(requestedNumeric("这里 EV 和 EQ 分别是多少？")?.needsEq, true);
  assert.equal(valuePolicy("请算EV，不要显示 EQ").ev.access, "on-demand");
  assert.equal(valuePolicy("Do not show EV but check equity.").eq.show, true);
  assert.equal(valuePolicy("Do not read or compute EV.").ev.access, "none");
  assert.equal(valuePolicy("不要计算或读取 EV。").ev.access, "none");
  assert.equal(
    valuePolicy("只读缓存，不要计算 EV，禁止读取 EV。").ev.access,
    "none",
  );
  assert.equal(
    valuePolicy("Do not calculate EV or equity.").eq.access,
    "existing",
  );
  assert.equal(
    valuePolicy("Do not read equity. What is the EV?").eq.access,
    "none",
  );
  assert.equal(valuePolicy("不展示 EV，但禁止读取权益").eq.access, "none");
  assert.equal(valuePolicy("不用改变下注尺度，但请解释 EV。").ev.show, true);
});
