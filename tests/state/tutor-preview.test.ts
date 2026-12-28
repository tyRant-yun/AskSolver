import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it } from "vitest";
import { tutorReply } from "../../contracts/research-tutor";
import {
  getProductLocale,
  setProductLocale,
} from "../../src/i18n/product-locale";
import { NodeFacts } from "../../src/modules/analysis/ResearchBubble";
import type { Focus } from "../../src/modules/analysis/research-focus";

const locale = getProductLocale();
afterEach(() => setProductLocale(locale));
const focus: Focus = {
  studyId: "a".repeat(64),
  path: [0, 1],
  seat: 0,
  panel: "strategy",
  combo: "7d7c",
};
function preview(valueStatus?: string, overrides = {}) {
  const reply = tutorReply.parse({
    ok: true,
    facts: {
      board: ["Qs", "8h", "4d"],
      line: ["OOP 过牌", "IP 下注到 11.25 bb"],
      quality: "训练",
      actor: 0,
      potBb: 33.75,
      actions: ["fold", "call"],
      frequencies: [0.4, 0.6],
      valueStatus,
      combo: {
        strategy: [0.25, 0.75],
        jointMass: 1,
        blocked: false,
        actionEv: null,
        ev: null,
        eq: null,
        ...overrides,
      },
    },
  });
  if (!reply.ok) throw Error(reply.message);
  return renderToStaticMarkup(
    createElement(NodeFacts, {
      focus,
      facts: reply.facts,
    }),
  );
}

it("distinguishes unloaded preview values from unavailable values in both languages", async () => {
  await setProductLocale("zh-CN");
  const lazy = preview("deferred");
  expect(lazy).toContain("本次预览未读取 EV 和 EQ");
  expect(lazy).toContain("75%");
  expect(lazy).not.toContain("EV (bb)");
  expect(lazy).not.toContain("—");
  expect(lazy).not.toContain("无可用数据");
  expect(preview("stored-deferred")).toContain("已存档");
  expect(preview()).toContain("无可用数据");
  await setProductLocale("en");
  expect(preview("deferred")).toContain("EV and EQ were not requested");
  expect(preview("stored-deferred")).toContain("Archived EV and EQ");
  expect(preview("ready")).toContain("means unavailable");
});

it("retains equity, actual zeroes and eligibility checks", async () => {
  await setProductLocale("en");
  const partial = preview("equity-ready", { eq: 0.5 });
  expect(partial).toContain("50%");
  expect(partial).toContain("EV was not requested");
  const ready = preview("ready", { eq: 0.5, ev: 0, actionEv: [0, 0.634] });
  expect(ready).toContain("0 bb");
  expect(ready).toContain("0.634");
  expect(preview("deferred", { blocked: true })).toContain(
    "blocked by the board",
  );
  const unreachable = preview("deferred", { jointMass: 0 });
  expect(unreachable).toContain("does not reach");
  expect(unreachable).not.toContain("not requested");
});
