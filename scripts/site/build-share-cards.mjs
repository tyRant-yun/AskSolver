import { chromium } from "playwright";
import { readFile } from "node:fs/promises";

const logo = await readFile("public/asksolver.svg", "utf8");
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  for (const variant of [
    { lang: "zh-Hans", title: "本地求解，<br>与 AI 一起研究扑克。", path: "site/media/share.png" },
    { lang: "en", title: "Local poker solver.<br>AI research assistant.", path: "site/media/share-en.png" },
  ]) {
    await page.setContent(
      '<!doctype html><html lang="' + variant.lang + '"><meta charset="utf-8"><style>' +
        '*{box-sizing:border-box}body{margin:0;background:#fbf9f2;color:#171923;font-family:"Segoe UI","Microsoft YaHei",sans-serif}' +
        'main{height:630px;padding:78px;border-bottom:18px solid #f9663b}' +
        '.brand{display:flex;align-items:center;gap:21px;font-weight:700;font-size:52px}' +
        'svg{width:76px;height:76px}h1{font-size:72px;letter-spacing:-3px;line-height:1.12;margin:34px 0 28px;max-width:865px}' +
        'p{font-size:34px;font-weight:600;margin:0;color:#9d361a}' +
        '.suits{position:absolute;right:79px;bottom:63px;font-size:43px;letter-spacing:13px;color:#171923}.suits i{font-style:normal;color:#a83d20}' +
        '</style><main><div class="brand">' + logo + 'AskSolver</div><h1>' + variant.title +
        '</h1><p>Ask. Solve. Understand.</p><div class="suits">♠<i>♥</i>♣<i>♦</i></div></main>',
    );
    await page.screenshot({ path: variant.path });
  }
} finally {
  await browser.close();
}
