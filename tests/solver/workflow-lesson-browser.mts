// Component-level offline gate. Real registry, AgentResult and LessonPanel.
// Both analyses, the model selector and workbench replies are synthetic.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "vite";
import { chromium } from "playwright";
import {
  example,
  fixture,
  requestId,
  turn,
  revision,
} from "./workflow-lesson-fixtures.ts";
import { composeLesson } from "../../runtime/research/workflows/teaching.ts";
import {
  lessonSnapshot,
  openingRequest,
  openingStatus,
} from "../../runtime/research/workflows/presentation.ts";

const outputDir = process.env.D6_EVIDENCE;
if (outputDir) await mkdir(outputDir, { recursive: true });
const invalid = fixture("我是不是可以把它理解成底对？");
const safe = await composeLesson(
  { intent: "strategy.compare", action: "bet-to:600" },
  invalid.data,
  invalid.ctx,
  async () =>
    JSON.stringify({
      lines: ["事实已经证明是底对，已在工作台打开。"],
      cards: ["d1"],
    }),
);
const request = openingRequest(safe, 0, true, true);
assert.ok(request);
const unconfirmed = openingStatus(
  request,
  requestId,
  { status: "shown", turn, revision },
  invalid.view,
);
assert.equal(unconfirmed, "failed");
const turns = [
  await example(),
  await example(true),
  {
    question: invalid.ctx.question,
    done: { answer: safe.text, context: "" },
    focus: invalid.focus,
    snapshot: lessonSnapshot(safe),
  },
];
if (outputDir)
  await writeFile(
    join(outputDir, "lessons.json"),
    JSON.stringify({ synthetic: true, turns }, null, 2),
  );
const entry = String.raw`
 import {createElement as h,useState} from "react";
 import {createRoot} from "react-dom/client";
 import {AgentResult} from "/src/modules/analysis/AgentResult.tsx";
 import {LessonPanel} from "/src/modules/analysis/lesson/LessonPanel.tsx";
 import "/src/modules/analysis/research-bubble.css";
 import "/src/modules/analysis/agent-answer.css";
 function Saved({row,stale,index,focus}){
   const [states,set]=useState({});
   function onOpen(id){
    window.opened.push([index,id]);
    set({...states,[id]:"pending"});
    setTimeout(()=>set({...states,[id]:index===2?window.unconfirmed:"denied"}),110);
   }
   return h("article",{"data-id":index},
    h("h2",{},row.question),
    h(AgentResult,{outcome:row.done,question:row.question,waiting:false,focus,disabled:true,display:{},edit:()=>{}}),
    h(LessonPanel,{snapshot:row.snapshot,stale,onOpen,states}));
 }
 function Thread(){
  const [scene,go]=useState(0);
  return h("main",{},
   h("div",{className:"banner"},h("b",{},"AskSolver · 离线复盘"),h("span",{},"模拟案例与模型选择 · 实际教学校验和图卡")),
   h("nav",{},h("span",{id:"current"},"当前选牌 · "+window.turns[scene].focus.combo),
    h("button",{id:"move",onClick:()=>go(1)},"换到 QQ"),
    h("button",{id:"unsafe",onClick:()=>go(2)},"校验失败示例")),
   ...(scene===2?[2]:scene===1?[0,1]:[0]).map(i=>h(Saved,{key:i,row:window.turns[i],stale:i!==scene,index:i,focus:window.turns[scene].focus})));
 }
 createRoot(document.getElementById("app")).render(h(Thread));
`;
const bundle = await build({
  configFile: false,
  logLevel: "error",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [
    {
      name: "lesson-gate",
      resolveId(id) {
        if (id === "entry" || id.replaceAll("\\", "/").endsWith("/entry"))
          return "\0lesson-gate";
      },
      load(id) {
        if (id === "\0lesson-gate") return entry;
      },
    },
  ],
  build: {
    write: false,
    minify: false,
    lib: { entry: "entry", formats: ["iife"], name: "LessonGate" },
  },
});
const built = Array.isArray(bundle) ? bundle[0] : bundle;
assert.ok("output" in built);
const js = built.output.find((c) => c.type === "chunk" && c.isEntry);
assert.ok(js?.type === "chunk");
const css = built.output
  .flatMap((a) =>
    a.type === "asset" && a.fileName.endsWith(".css") ? [String(a.source)] : [],
  )
  .join("\n");
assert.ok(css.includes(".rl-lesson"));
const browser = await chromium.launch({
  headless: true,
  args: [
    "--disable-gpu",
    "--disable-extensions",
    "--no-first-run",
    "--disable-background-networking",
  ],
});
try {
  const page = await browser.newPage({
    viewport: { width: 800, height: 1000 },
    locale: "zh-CN",
    offline: true,
  });
  page.setDefaultTimeout(4500);
  const errors: string[] = [],
    requests: string[] = [];
  await page.route("**/*", (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setContent(
    '<!doctype html><html lang="zh"><body class="rl-study-reader"><div id="rl-research-assistant" class="rl-tutor"><div id="app"></div></div></body></html>',
  );
  await page.addStyleTag({ content: css });
  await page.addStyleTag({
    content: `
 *{box-sizing:border-box}
 body{background:#edf3f6;margin:0;--study-text:#203347;--study-muted:#516678;--study-panel:#fff;--study-raised:#edf4f6;--hu-primary-bg:#14675f;--hu-primary-fg:white;
 --workspace-selected:#e6f3f1;--workspace-accent:#126e64;--workspace-panel:#fff;--hu-focus:#188277;--study-accent:#13746a}
 .rl-study-reader #rl-research-assistant.rl-tutor{position:relative;max-width:730px;inset:auto;width:auto;height:auto;margin:auto!important;padding:18px!important;box-shadow:none;border-radius:0}
 #app main{display:grid;gap:14px}
 #app article{padding:18px 22px;background:white;border:1px solid var(--line);border-radius:16px;min-width:0}
 #app .banner,#app nav{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
 #app .banner{justify-content:space-between;color:#486170;font-size:12px}
 #app .banner b{color:#125d56;font-size:17px}
 #app nav #current{margin-right:auto;font-weight:650}
 #app nav button{padding:6px 12px;border:1px solid #ccd9df;border-radius:8px;background:white;color:inherit;cursor:pointer}
 #app h2{margin:0 0 12px;font-size:17px;line-height:1.6}
 #app .rl-lesson{margin-bottom:0}
 @media(max-width:480px){
 .rl-study-reader #rl-research-assistant.rl-tutor{padding:8px!important}
 #app article{padding:11px}
 }
 `,
  });
  await page.evaluate(
    (a) => {
      Object.assign(window, a);
    },
    { turns, unconfirmed, opened: [] },
  );
  await page.addScriptTag({ content: js.code });
  const original = page.locator("article").first();
  const answer = original.locator(".rl-agent-result");
  const evidence = original.locator(".rl-lesson");
  const capture = async (name: string) => {
    if (outputDir)
      await page.screenshot({
        path: join(outputDir, name + ".png"),
        fullPage: true,
      });
  };
  await original.waitFor();
  const before = await answer.innerText();
  assert.match(before, /Q\s*♦\s*J\s*♦.*顶对.*后门方片同花/s);
  assert.match(before, /高 35 个百分点/);
  assert.match(before, /固定了后续策略/);
  assert.equal(await answer.locator(".rl-agent-presentation").count(), 1);
  assert.equal(await answer.getByRole("table").count(), 1);
  assert.ok(before.indexOf("高 35 个百分点") < before.indexOf("本机证据"));
  assert.ok(before.indexOf("本机证据") < before.indexOf("固定了后续策略"));
  const actionRows = answer.getByRole("table");
  assert.match(await actionRows.innerText(), /2\.0103.*2\.0101/s);
  assert.match(await evidence.innerText(), /仅在回答中展示/);
  await capture("01-lesson");
  if (outputDir)
    await answer.screenshot({ path: join(outputDir, "answer.png") });
  await answer.locator(".rl-policy-switch").getByRole("button", { name: "频率" }).click();
  assert.deepEqual(await actionRows.locator(".rl-frequency-gap").allTextContents(), ["+35", "−35"]);
  if (outputDir)
    await answer.screenshot({ path: join(outputDir, "frequency.png") });
  await answer
    .locator(".rl-policy-switch")
    .getByRole("button", { name: "EV", exact: true })
    .click();
  assert.equal(
    await answer.locator(".rl-evidence-table-head").getAttribute("data-view"),
    "ev",
  );
  const benchmark = answer.getByRole("group", { name: "EV 差值基准" });
  assert.match(await actionRows.innerText(), /−0\.0002/);
  await benchmark.getByRole("button", { name: "策略 EV" }).click();
  assert.match(await actionRows.innerText(), /\+0\.00006.*−0\.00014/s);
  if (outputDir)
    await answer.screenshot({ path: join(outputDir, "strategy-ev.png") });
  await benchmark.getByRole("button", { name: "最高 EV" }).click();
  assert.match(await actionRows.innerText(), /−0\.0002/);
  await evidence.getByRole("button", { name: "行动 EV", exact: true }).click();
  assert.match(await evidence.innerText(), /2\.0103 bb/);
  await evidence.locator("summary").click();
  const refs = await evidence.locator(".rl-lesson-refs").innerText();
  assert.match(refs, /0\.7 fraction.*35 pct.*combo\.inspect.*range\.equity/s);
  await capture("02-raw");
  await evidence.locator("summary").click();
  await evidence.getByRole("button", { name: "权益分布" }).click();
  assert.equal(await evidence.locator("svg circle").count(), 5);
  assert.equal(await evidence.locator("svg path,svg polyline").count(), 0);
  await page.setViewportSize({ width: 380, height: 840 });
  const points = evidence.getByRole("group", { name: "查看权益分位点" });
  assert.ok(await points.locator("button").evaluateAll(buttons =>
    buttons.every(b => b.scrollHeight <= b.clientHeight + 1 && b.scrollWidth <= b.clientWidth + 1)));
  assert.match(await evidence.locator(".rl-equity-focus").innerText(), /48\.5%/);
  await points.getByRole("button").last().click();
  assert.match(await evidence.locator(".rl-equity-focus").innerText(), /90\.1%/);
  await points.getByRole("button").first().press("Enter");
  assert.match(await evidence.locator(".rl-equity-focus").innerText(), /9\.5%/);
  if (outputDir)
    await evidence.screenshot({ path: join(outputDir, "equity.png") });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    true,
  );
  await capture("03-curve-mobile");
  await page.setViewportSize({ width: 800, height: 1000 });
  assert.equal(
    await page.evaluate(
      () => (window as unknown as { opened: number[][] }).opened.length,
    ),
    0,
  );
  await evidence.getByRole("button", { name: "在工作台查看来源" }).click();
  await evidence.getByText(/未获打开权限/).waitFor();
  assert.ok(
    await evidence
      .getByRole("button", { name: "在工作台查看来源" })
      .isDisabled(),
  );
  await capture("04-denied");
  await page.locator("#move").click();
  await page.locator("article").nth(1).waitFor();
  assert.match(await page.locator("#current").innerText(), /QhQd/);
  assert.match(
    await page.locator("article").nth(1).innerText(),
    /口袋超对.*这条线很少出现/s,
  );
  assert.match(await evidence.innerText(), /位置已变/);
  await evidence.locator("summary").click();
  assert.equal(await evidence.locator(".rl-lesson-refs").innerText(), refs);
  await evidence.locator("summary").click();
  await answer
    .locator(".rl-policy-switch")
    .getByRole("button", { name: "对照", exact: true })
    .click();
  const after = await answer.innerText();
  assert.match(after, /原节点 · 已保留/);
  assert.equal(after.replace("原节点 · 已保留", "当前节点"), before);
  await capture("05-moved");
  await page.locator("#unsafe").click();
  await page.getByText(/未通过校验/).waitFor();
  assert.doesNotMatch(await answer.innerText(), /底对|已在工作台打开/);
  assert.match(await answer.innerText(), /顶对.*后门方片同花/);
  await evidence.getByRole("button", { name: "在工作台查看来源" }).click();
  await evidence.getByText(/未确认打开/).waitFor();
  assert.deepEqual(
    await page.evaluate(
      () => (window as unknown as { opened: number[][] }).opened,
    ),
    [
      [0, 2],
      [2, 0],
    ],
  );
  await capture("06-failure");
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  console.log(
    "PASS · Chromium offline, real AgentResult and LessonPanel · 6 scenes, 3 synthetic turns, 5 equity points, 2 explicit simulated open attempts, 0 page errors, 0 network requests.",
  );
} finally {
  await browser.close();
}
