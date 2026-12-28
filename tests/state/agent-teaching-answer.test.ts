import { createElement } from "react";
import { ManualLockChart } from "../../src/modules/analysis/AgentProposal";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { outcome, type Outcome } from "../../contracts/research-agent";
import { AgentResult, localTranscript } from "../../src/modules/analysis/AgentResult";
import {
  Answer,
  answerSections,
  splitAnswerLead,
  splitAnswerForPresentation,
  splitTeachingFooter,
} from "../../src/modules/analysis/AgentAnswer";

it("renders pot arithmetic as plain text without evaluating markup or rewriting code", () => {
  const show = (text:string) => renderToStaticMarkup(createElement(Answer,{text}));
  const formula = "\\[\n40.84\\%\\times99.6-33.2\n=+7.48\\text{ bb}\n\\]";
  expect(show(formula)).toContain("40.84% × 99.6-33.2 =+7.48 bb");
  expect(show("门槛 \\(\\frac{50.2}{200}=25.1\\%\\)")).toContain("(50.2) ÷ (200)=25.1%");
  expect(show("\\[\\frac{50.2}{149.8+50.2}=\\boxed{25.10\\%}\\]")).toContain("(50.2) ÷ (149.8+50.2)=25.10%");
  expect(show("\\[\\begin{aligned}\nEV(\\text{跟注})&=权益\\times底池-成本\\\\\n&=\\mathbf{-2.286\\ bb}\n\\end{aligned}\\]")).toContain("EV(跟注)=权益 × 底池-成本 =-2.286 bb");
  expect(show("$$1+2\\text{<img src=x>}$$")).not.toContain("<img");
  expect(show("~~~\n"+formula+"\n~~~")).toContain("\\times");
  expect(show("\\[2\\unknown{3}\\]")).toContain("\\unknown");
});

const studyId = "a".repeat(64),
  turn = "11111111-1111-4111-8111-111111111111",
  receiptSha256 = "b".repeat(64);
const visual = {
  kind: "strategy",
  studyId,
  path: [],
  board: ["9c", "6s", "2d"],
  seat: 0,
  combo: "7h7d",
  potBb: 22.5,
  actions: ["check", "bet-to:743", "bet-to:1688"],
  frequencies: [0.2593, 0.3719, 0.3688],
  strategy: [0.167, 0.4287, 0.4043],
  actionEv: [14.222429, 14.155916, 14.179561],
  eq: 0.634,
  ev: 14.1766,
};
const trace = {
  version: 1,
  turn,
  events: [
    {
      seq: 1,
      operation: "combo.inspect",
      status: "ok",
      durationMs: 1,
      references: [{ studyId, path: [], seat: 0, combo: "7h7d" }],
      receiptSha256,
    },
  ],
};
const presentation = {
  turn,
  plan: {
    version: 1,
    blocks: [
      { kind: "evidence", ref: "e1", view: "frequency" },
      { kind: "evidence", ref: "e1", view: "ev" },
    ],
  },
  visuals: [{ id: "e1", seq: 1, receiptSha256, visualIndex: 0 }],
  knowledge: [],
};
const props = {
  waiting: false,
  focus: null,
  disabled: false,
  display: { current: () => null, show: async () => null },
  edit: () => {},
};
function render(answer: string, options: Partial<Outcome> = {}) {
  return renderToStaticMarkup(
    createElement(AgentResult, {
      ...props,
      outcome: outcome.parse({
        answer,
        context: "fixture",
        trace,
        visuals: [visual],
        presentation,
        ...options,
      }),
    }),
  );
}
const theory =
  "混合频率不是单手 EV 的函数。一个行动略高不证明重新求解后的均衡更优。";
const headed =
  "## 直接回答\n\n当前解存在三向混合，不能直接把单手改成纯过牌。\n\n## 为什么混合\n\n" +
  theory.repeat(20) +
  "\n\n## 如何验证\n\n受控对照。";
const fence = String.fromCharCode(96).repeat(3);

describe("Teaching answer first", () => {
  it("keeps a calculation and its explanation before the strategy panel", () => {
    const prose="跟完还得打河牌。\n\n如果双方过牌，收益为：\n\n- 0.4 × 90 − 30 = 6 bb\n\n河牌仍有下注风险。";
    const html=render(prose);
    expect(html.indexOf("河牌仍有下注风险")).toBeGreaterThan(0);
    expect(html.indexOf("河牌仍有下注风险")).toBeLessThan(html.indexOf('data-presentation-version="1"'));
  });
  it("only offers interactive views with complete strategy evidence", () => {
    expect(render("看过牌和小注。")).toContain("rl-policy-switch");
    expect(render("看过牌。",{visuals:[{...visual,actionEv:null} as NonNullable<Outcome["visuals"]>[number]]})).not.toContain("rl-policy-switch");
  });
  it("summarizes only a single complete lock distribution over physical combos", () => {
    const row={check:0.5,"bet-to:400":0.5};
    const preview=(rows:unknown)=>renderToStaticMarkup(createElement(ManualLockChart,
      {plan:{studyId,root:[],path:[],mode:"response",rounds:1,rule:{kind:"manual",rows}}}));
    expect(preview({JcKc:row,JdKh:row})).toContain("50%");
    expect(preview({JcKc:row,JdKh:{check:1}})).toBe("");
    expect(preview({JcKc:{check:0.5}})).toBe("");
  });
  it("keeps the poker explanation and takeaway ahead of a figure", () => {
    const story = "这手先弃。\n\n这个价格假设能直接摊牌。\n\n他河牌还能推，你未必能看到底牌。\n\n下一次先看跟完还剩多少后手。";
    const html = render(story);
    expect(html.indexOf("下一次先看")).toBeGreaterThan(0);
    expect(html.indexOf("下一次先看")).toBeLessThan(html.indexOf('data-presentation-version="1"'));
    const text = story + "\n\n## 核对\n\n读数。";
    const { lead, rest } = splitAnswerForPresentation(text);
    expect(lead.trim()).toBe(story);
    expect(lead + rest).toBe(text);
  });
  it("splits heading and short opening paragraph as one exact block, retains CRLF", () => {
    for (const text of [headed, headed.replaceAll("\n", "\r\n")]) {
      const p = splitAnswerLead(text);
      expect(p.lead).toContain("直接回答");
      expect(p.lead).toContain("三向混合");
      expect(p.rest).toContain("为什么混合");
      expect(p.lead + p.rest).toBe(text);
      expect(answerSections(p.rest)).toEqual(["为什么混合", "如何验证"]);
    }
  });
  it("keeps reference definitions, code, tables and inline syntax semantically intact", () => {
    const reference =
      "## 结论\n\n[来源][note]。\n\n其余段落。\n\n[note]: https://example.org";
    expect(splitAnswerLead(reference)).toEqual({ lead: "", rest: reference });
    for (const raw of [
      fence + "ts\nconst x = 0;\n" + fence + "\n\n后文",
      "| A | B |\n|---|---|\n|1|2|\n\n总结",
    ]) {
      expect(splitAnswerLead(raw)).toEqual({ lead: "", rest: raw });
    }
    const linked =
      "## 结论\n\n**相关** [理论](https://example.org) 。\n\n详细。";
    const p = splitAnswerLead(linked);
    expect(p.lead).toContain("[理论](https://example.org)");
    expect(p.lead + p.rest).toBe(linked);
  });
  it("renders one primary composition before full original body; support is collapsible, original text is not", () => {
    const other = outcome.parse({answer:"",context:"", visuals:[visual, {...visual,combo:"7s7d"}]}).visuals;
    const html = render(headed, { visuals: other });
    expect(html).not.toContain("其他已核对证据");
    expect(html.indexOf("三向混合")).toBeLessThan(
      html.indexOf('data-presentation-version="1"'),
    );
    expect(html.indexOf('data-presentation-version="1"')).toBeLessThan(
      html.indexOf("更多策略图与理论依据"),
    );
    expect(html.indexOf("更多策略图与理论依据")).toBeLessThan(
      html.lastIndexOf("为什么混合"),
    );
    expect(html).toContain('data-presentation-support="true"');
    expect(html).toMatch(/<details class="rl-answer-support"><summary>/);
    expect(html).toContain("跳到讲解章节");
    expect(html.match(/受控对照。/g)).toHaveLength(1);
    expect(
      html.match(/一个行动略高不证明重新求解后的均衡更优。/g),
    ).toHaveLength(20);
    expect(html).toContain("rl-answer-continuation");
    expect(html).not.toContain("模型摘要");
  });
  it("combines two views only when bound to the same receipt", () => {
    const html = render(headed);
    expect(html.match(/class="rl-evidence-strategy"/g)).toHaveLength(1);
    expect(html).toContain('data-view="full"');
    expect(html).toContain("42.9%");
    expect(html).toContain("14.155916");
    expect(html).not.toContain("更多策略图与理论依据");
  });
  it("recognizes bilingual local report separators without treating ordinary prose as a report", () => {
    expect(localTranscript("Solver 核对\n原文\n\n模型讲解\n解释")).toBe("Solver 核对\n原文");
    expect(localTranscript("Solver check\r\noriginal\r\n\r\nModel commentary\r\nbody")).toBe("Solver check\r\noriginal");
    expect(localTranscript("讨论模型讲解时不能删掉后文")).toBeUndefined();
    expect(localTranscript("段落\n\n模型讲解\n结论")).toBeUndefined();
  });
  it("long no-lead answer keeps complete original prose before primary evidence and offers a jump", () => {
    const raw = "开头很长：" + theory.repeat(18);
    const html = render(raw);
    expect(html).toContain("查看关键证据 ↓");
    expect(html.indexOf("查看关键证据")).toBeLessThan(
      html.indexOf('data-presentation-version="1"'),
    );
    expect(html.indexOf("开头很长")).toBeLessThan(
      html.indexOf('data-presentation-version="1"'),
    );
    expect(html.match(/开头很长/g)).toHaveLength(1);
  });
  it("legacy/invalid plan preserves answer and makes backing data optional rather than claiming a dynamic plan", () => {
    const malicious =
      '## 直接回答\n\n<span onclick="eval()">不执行</span>。\n\n' +
      theory.repeat(15);
    const html = render(malicious, { presentation: undefined });
    expect(html).not.toContain("data-presentation-version");
    expect(html).toContain("核对策略与数据");
    expect(html).toContain("&lt;span onclick=");
    expect(html).not.toContain("<span onclick=");
    const invalid = render(headed, {
      presentation: {
        ...outcome.parse({ answer: "x", context: "", presentation })
          .presentation!,
        turn: "22222222-2222-4222-8222-222222222222",
      },
    });
    expect(invalid).not.toContain("data-presentation-version");
    expect(invalid).toContain("受控对照。");
    expect(
      render("没有当前证据。", { visuals: undefined, presentation: undefined }),
    ).not.toContain("核对策略与数据");
  });
});

it("a figure follows an intact opening section and only genuine current teaching footer is separated", () => {
  const text = "## 小节\n\n结论。\n\n- 依据一\n- 依据二\n\n## 下一节\n\n原理。";
  const part = splitAnswerForPresentation(text);
  expect(part.lead).toContain("依据二");
  expect(part.rest).toContain("下一节");
  expect(part.lead + part.rest).toBe(text);
  const source =
    "\n\n本机教学参考（非本档求解实测）：[理论](https://example.org)（mixing@asksolver-theory/3）";
  const t = outcome.parse({
    answer: "",
    context: "",
    trace: {
      ...trace,
      events: [
        {
          ...trace.events[0],
          knowledgeRefs: [
            {
              id: "mixing",
              catalogVersion: "asksolver-theory/3",
              sourceVersion: "v3",
            },
          ],
        },
      ],
    },
  }).trace!;
  expect(splitTeachingFooter(text + source, t)).toEqual({
    prose: text,
    footer: source,
  });
  const english = "\n\nLocal teaching references (separate from this study’s solver results) · [Theory](https://example.org) (mixing@asksolver-theory/3)";
  expect(splitTeachingFooter(text + english, t)).toEqual({ prose: text, footer: english });
  expect(splitTeachingFooter(text + source.trimStart(), t).footer).toBe("");
  expect(splitTeachingFooter(text + english + "\nmore prose", t).footer).toBe("");
  expect(splitTeachingFooter(text + source)).toEqual({
    prose: text + source,
    footer: "",
  });
  expect(
    splitTeachingFooter(text + source.replace("mixing@", "other@"), t).footer,
  ).toBe("");
});
