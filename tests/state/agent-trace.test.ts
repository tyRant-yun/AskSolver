import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect } from "vitest";
import { AgentTrace } from "../../src/modules/analysis/AgentTrace";
import { splitAnswerLead } from "../../src/modules/analysis/AgentAnswer";
import { researchTrace } from "../../contracts/research-agent";
import { turnBudget } from "../../runtime/research/turn-budget";
const event = {
  seq: 1,
  operation: "view.current",
  status: "ok",
  durationMs: 1,
  references: [{ studyId: "7".repeat(64), path: [], seat: 0, combo: "7s7h" }],
  receiptSha256: "a".repeat(64),
};
const render = (events: unknown[], budget?: unknown) =>
  renderToStaticMarkup(
    createElement(AgentTrace, {
      trace: researchTrace.parse({
        version: 1,
        turn: "00000000-0000-4000-8000-000000000001",
        events,
        ...(budget ? { budget } : {}),
      }),
    }),
  );
describe("Agent trace and answer lead", () => {
  it("does not claim a lookup if none occurred, and shows missing results", () => {
    const html = render([
      event,
      {
        seq: 2,
        operation: "combo.inspect",
        status: "error",
        code: "COMBO_NOT_FOUND",
        durationMs: 1,
        references: [],
      },
    ]);
    expect(html).toContain("未调用知识检索");
    const summary=html.split("</summary>")[0];
    expect(summary).not.toContain("未调用知识检索");
    expect(summary).not.toContain("次模型");
    expect(summary).toContain("项未取得");
    expect(html).toContain("未找到该组合证据");
    expect(html).toContain("77777777");
    expect(html).not.toContain("<details open");
  });
  it("keeps failed attempts in a completed trace without claiming missing evidence", () => {
    const b = turnBudget({ provider: "compatible", model: "fixture", key: "" }, "读取组合");
    const html = render([
      event,
      { seq: 2, operation: "combo.inspect", status: "error", code: "RESEARCH_FAILED", durationMs: 1, references: [] },
      { ...event, seq: 3, operation: "combo.inspect" },
    ], b.receipt());
    expect(html).toContain("次尝试失败");
    expect(html).toContain("RESEARCH_FAILED");
    expect(html).not.toContain("项未取得");
  });
  it("shows a typed, readable negative receipt and excluded tool attempts", () => {
    const b = turnBudget(
      {
        provider: "deepseek",
        model: "deepseek-v4-pro",
        key: "",
        researchBudget: "quick",
        reasoning: "high",
      },
      "读取组合",
    );
    b.rejectedAttempt();
    b.fallback("provider-incomplete");
    const html = render(
      [
        event,
        {
          seq: 2,
          operation: "tool.unknown",
          status: "error",
          code: "UNKNOWN_TOOL",
          durationMs: 0,
          references: [],
        },
      ],
      b.receipt(),
    );
    expect(html).toContain("未识别的工具请求");
    expect(html).toContain("不在本轮工具清单中");
    expect(html).toContain("未进入工具预算 1 次");
    expect(html).toContain("模型答复不完整");
    expect(html).toContain("本机阶段性结果");
  });
  it("distinguishes empty retrieval from retrieved knowledge and version", () => {
    const lookup = {
      seq: 2,
      operation: "theory.search",
      status: "ok",
      durationMs: 1,
      references: [],
    };
    expect(render([event, lookup])).toContain("知识检索无条目");
    const html = render([
      event,
      {
        ...lookup,
        knowledgeRefs: [
          {
            id: "mixed-support",
            catalogVersion: "asksolver-theory/1",
            sourceVersion: "v1",
          },
        ],
      },
    ]);
    expect(html).toContain("混合策略与行动无差异");
    expect(html).toContain("asksolver-theory/1");
    expect(html).toContain("v1");
  });
  it("keeps exact raw answer and never splits headings, code or tables", () => {
    const text =
      "**不能直接给出。** 树没有此尺度。\n\n## 可复现方案\n- 加入此档重新计算。";
    const parts = splitAnswerLead(text);
    expect(parts.lead).toContain("不能直接给出");
    expect(parts.lead + parts.rest).toBe(text);
    for (const t of [
      "## 结论\n正文",
      "```ts\nhello\n```\n\n继续",
      "| A | B |\n|---|---|\n|1|2|\n\n总结",
    ])
      expect(splitAnswerLead(t).lead).toBe("");
  });
});
