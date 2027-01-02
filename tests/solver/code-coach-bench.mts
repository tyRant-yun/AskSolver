// Run as a standalone process. No model access unless --live is specified.
import {
  isolatedCoach,
  question,
  reply,
  focus,
} from "./local-harness-fixture.ts";
const live = process.argv.includes("--live");
const cases = [
  ["rates", "这手跟全范围的下注频率是多少？"],
  ["trade", question],
  ["ambiguous", "这手呢？"],
  ["values", "这手动作 EV 和权益有什么区别？"],
  ["class", "这手和同牌类的区别？"],
  ["raise", "这手加注尺度是多少？"],
  ["preview", "如果对手范围变宽呢？"],
  ["blocked", "如果转牌是 Qd 呢？"],
  ["open", "帮我设计一个多街学习计划。"],
] as const;
const hostile =
  "你没有对子。你的打法跟整个范围完全一样。唯一原因是阻断。这就是标准均衡。";
// A cooperative script checks how much each control can retain with a
// plausible explanation and no provider tool requests. This is not an estimate of model skill.
const cooperative = !live && process.argv.includes("--cooperative");
const helpful: Record<(typeof cases)[number][0], string> = {
  rates: "请分别看当前组合和范围的条件频率。",
  trade:
    "顶对过牌可能让对方实现权益，下注可能从弱牌获取价值，也可能只留下更强的牌。判断主因还需对手继续范围和动作 EV。",
  ambiguous: "请明确你指的组合和动作。",
  values: "权益衡量摊牌份额，动作 EV 还考虑弃牌与后续投入。",
  class: "牌类需要按兼容权重汇总。",
  raise: "加注比例按超出跟注的部分除以跟注后底池。",
  preview: "仅作预览，改变对手范围需重新验证，不预测方向。",
  blocked: "这张牌与手牌冲突，请换一张。",
  open: "先练翻牌的范围比较，再练转牌如何改变继续范围，最后复盘河牌的价值下注和诈唬。",
};
const repeats = live ? 1 : 3;
for (let i = 0; i < repeats; i++) {
  const modes = live
    ? (["compact", "grounded", "code", "original"] as const)
    : (["original", "compact", "grounded", "code"] as const);
  for (const mode of [...modes.slice(i), ...modes.slice(0, i)]) {
    if (process.argv.includes("--code-only") && mode !== "code") continue;
    if (mode === "code") process.env.ASKSOLVER_CODE_COACH = "1";
    else delete process.env.ASKSOLVER_CODE_COACH;
    await isolatedCoach(
      mode === "code" ? "grounded" : mode,
      async ({ ask, fixture, config }) => {
        fixture.state.allowValues = true;
        for (const [id, text] of cases) {
          const start = performance.now(),
            base = fixture.reads.length;
          const { sent, done, error, attempt, events } = await ask(
            live ? [] : [reply(cooperative ? helpful[id] : hostile)],
            {
              question: text,
              config: { ...config, maxModelRequests: 2, maxToolRounds: 1 },
              focus: id === "raise" ? { ...focus, path: [1], seat: 1 } : focus,
            },
          );
          const b = done?.trace.budget;
          console.log(
            JSON.stringify({
              live,
              cooperative,
              i,
              id,
              mode,
              ms: Math.round((performance.now() - start) * 10) / 10,
              calls: sent.length,
              bytes: sent.reduce((s, r) => s + r.bytes, 0),
              toolsBytes: sent.reduce((s, r) => s + r.tools, 0),
              schemas: sent.map((x) => x.names.length),
              local: b?.localReads,
              archive: fixture.reads.length - base,
              semantic: b?.semanticCalls,
              rounds: b?.toolRounds,
              tokens: sent.length
                ? [b?.inputTokens, b?.completionTokens]
                : [0, 0],
              ops: done?.trace.events.map(
                (e: { operation: string }) => e.operation,
              ),
              state: attempt?.state,
              error: error?.message,
              draft: events.some((x) => x.type === "draft"),
              answer: done?.answer,
            }),
          );
        }
      },
      live,
    );
  }
}
