// Bind the no-script view and the reading guides to the exact bundled study.
import assert from "node:assert/strict";
import { catalog, sample, sampleFile } from "./check-samples.mjs";

const load = (key) =>
  sample(sampleFile("astra", key), catalog.cases.astra.paths[key].sha256)[key];
const turn = load("1-1-ac");
const facing = load("1-1-ac-0-2");
assert.deepEqual(turn.board, ["Qs", "8h", "4d", "Ac"]);
assert.deepEqual(facing.board, turn.board);
assert.deepEqual(turn.actions, ["check", "bet-to:1328", "bet-to:3320"]);
assert.deepEqual(facing.actions, ["fold", "call", "raise-to:8340"]);
assert.equal(turn.potBb, 33.2);
assert.equal(facing.potBb, 66.4);
const row = (node, hand) =>
  node.original.rows[0].find((r) => r[0] === hand && r[1] > 0);
const sev = row(turn, "7s7h");
const pct = (x) => (100 * x).toFixed(2) + "%";
const amount = (x) => x.toFixed(3).replace("-", "−") + " bb";
const defense = (hand) => {
  const entry = row(facing, hand);
  assert.equal(entry[6][0], 0);
  return { equity: pct(entry[3]), call: amount(entry[6][1]), fold: "0 bb" };
};
export const example = {
  version: "v" + catalog.version,
  check: pct(sev[5][0]),
  checkEV: amount(sev[6][0]),
  betEV: amount(sev[6][1]),
  difference: amount(sev[6][0] - sev[6][1]),
  sevens: defense("7s7h"),
  nines: defense("9s9d"),
  range: pct(1 - turn.original.frequencies[0]),
};

export function studySummary(t) {
  const x = example;
  return `<section class="study-summary">
<p>AskSolver · ${x.version} · HU 3-bet · BB vs BTN</p>
<h1>${t("翻后策略工作台 · Q♠ 8♥ 4♦", "Postflop study · Q♠ 8♥ 4♦")}</h1>
<p>${t("这是可交互的预计算示例。翻牌底池 20 bb，双方有效后手 90 bb。BB 下注 33% 底池，BTN 跟注，转牌 A♣。", "Explore a precomputed solution. The flop starts with 20 bb in the pot and 90 bb behind. BB bets 33% pot, BTN calls and the A♣ turns.")}</p>
<h2>${t("转牌的两个决策", "Two decisions on the turn")}</h2>
<p>${t(`BB 持 7♠7♥ 的过牌频率为 ${x.check}，下注 40% 底池的 EV 比过牌低 ${x.difference}。全范围下注频率为 ${x.range}。`, `With 7♠7♥, BB checks ${x.check} of the time. Betting 40% pot gives up ${x.difference} relative to checking. Across the entire range, BB bets ${x.range}.`)}</p>
<p>${t("如果 BB 过牌、BTN 下注满池，此时弃牌 EV 记为 0 bb。以下跟注 EV 沿用示例中的河牌策略。", "If BB checks and BTN bets pot, folding is worth 0 bb at this decision. Call EV includes the river strategy in this solution.")}</p>
<table><thead><tr><th>BB</th><th>${t("权益", "Equity")}</th><th>${t("跟注 EV", "Call EV")}</th></tr></thead>
<tbody>${[
    ["7♠7♥", x.sevens],
    ["9♠9♦", x.nines],
  ]
    .map(
      ([hand, result]) =>
        `<tr><th scope="row">${hand}</th><td>${result.equity}</td><td>${result.call}</td></tr>`,
    )
    .join("")}</tbody></table>
<p>${t("打开 JavaScript 后可切换组合并比较 49 张转牌。网页仅浏览现有解。自行设定范围、计算河牌和使用 AI 需桌面版。", "Enable JavaScript to compare combos and 49 turns. The browser reads saved results. Use the desktop app for your own ranges, river solves and AI tools.")}</p>
<nav><a href="../quick-start/">${t("复现输入", "Study inputs")}</a> · <a href="../equity-vs-ev/">${t("看懂跟注 EV", "Read call EV")}</a> · <a href="../windows/">${t("桌面版", "Desktop")}</a></nav>
</section>`;
}
