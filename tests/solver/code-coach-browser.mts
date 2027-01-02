// Standalone offline component gate, no native solver or desktop required.
// Render the actual HTTP outcomes in the client and change focus in place.
import { build } from "vite";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import {
  isolatedCoach,
  focus,
  question,
  reply,
} from "./local-harness-fixture.ts";

const bundle = await build({
  configFile: false,
  logLevel: "error",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [
    {
      name: "isolated-result",
      resolveId(id) {
        if (id === "entry" || id.replaceAll("\\", "/").endsWith("/entry")) return "\0entry";
      },
      load(id) {
        if (id === "\0entry")
          return `
 import {createElement as h,useState} from 'react';
 import {createRoot} from 'react-dom/client';
 import {AgentResult} from '/src/modules/analysis/AgentResult.tsx';
 function Thread(){
   const [next,setNext]=useState(false);
   return h('main',{},h('button',{id:'move',onClick:()=>setNext(true)},'下一节点'),
     ...window.turns.slice(0,next?2:1).map(({q,done},i)=>h('article',{key:i},h('h2',{},q.question),
       h(AgentResult,{outcome:done,question:q.question,waiting:false,focus:window.turns[Number(next)].q.focus,disabled:true,display:{},edit:()=>{}}))));
 }
 createRoot(document.body).render(h(Thread));`;
      },
    },
  ],
  build: {
    write: false,
    minify: false,
    lib: { entry: "entry", formats: ["iife"], name: "Test" },
  },
});
const built = Array.isArray(bundle) ? bundle[0] : bundle;
assert.ok("output" in built);
const output = built.output;
const script = output.find((x) => x.type === "chunk" && x.isEntry);
assert.ok(script && script.type === "chunk");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
try {
  const page = await browser.newPage({ viewport: { width: 820, height: 850 } });
  await page.route("**/*", (r) => r.abort());
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  process.env.ASKSOLVER_CODE_COACH = "1";
  await isolatedCoach("grounded", async ({ ask }) => {
    const turns = [];
    for (const [text, where] of [
      [question, focus],
      ["这手加注尺度是多少？", { ...focus, seat: 1, path: [1] }],
    ] as const) {
      const { q, done, sent } = await ask([reply("你没有对子。")], {
        question: text,
        focus: where,
      });
      assert.equal(sent.length, 0);
      turns.push({ q: { question: q.question, focus: q.focus }, done });
    }
    await page.setContent(
      "<!doctype html><html lang='zh'><body></body></html>",
    );
    await page.evaluate(
      (t) => Object.assign(window, { turns: t }) && true,
      turns,
    );
    await page.addScriptTag({ content: script.code });
    const first = page.locator("article").first();
    await first.waitFor({ timeout: 5000 });
    const before = await first.innerText();
    assert.match(before, /顶对/);
    assert.match(before, /70%.*全范围 35%/s);
    assert.match(before, /取舍假设/);
    assert.doesNotMatch(before, /没有对子/);
    await page.click("#move");
    await page.locator("article").nth(1).waitFor({ timeout: 3000 });
    assert.equal(await first.innerText(), before);
    assert.match(
      await page.locator("article").nth(1).innerText(),
      /加注到 18 bb.*超出跟注 12 bb.*50%/s,
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS · AgentResult in Chromium · two HTTP outcomes, preserved first answer, verified action amounts, zero model requests",
    );
  });
} finally {
  await browser.close();
}
