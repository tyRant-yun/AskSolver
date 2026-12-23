import {
  resultEv,
  resultFrequency,
} from "../../src/modules/analysis/result-display.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  comboStrategyEntries,
  formatNodeEv,
  formatNodePercent,
} from "../../src/modules/analysis/combo-strategy.ts";

test("组合色块按节点行动顺序读取原始频率、尺度和对应 EV", () => {
  const actions = ["Fold", "Check", "Bet(100)", "Bet(300)"];
  const entries = comboStrategyEntries(
    { allocation: [0, 0.5, 0.2, 0.1], actionEvBb: [0, 0.74, -0.06, 0.83] },
    actions,
    { potBb: 5, investedBb: [0, 0], actor: 0 },
  );
  assert.deepEqual(
    entries.map(({ name, potSize, frequency, evBb }) => [
      name,
      potSize,
      frequency,
      evBb,
    ]),
    [
      ["下注至 1 bb", "20%底池", 0.2, -0.06],
      ["下注至 3 bb", "60%底池", 0.1, 0.83],
      ["过牌", undefined, 0.5, 0.74],
    ],
  );
  assert.match(entries[0].color, /--hu-action-wager-small/);
  assert.match(entries[1].color, /--hu-action-wager-large/);
  assert.match(entries[2].color, /--hu-action-check/);
});

test("缺失或无效读数不生成行动色块或零值", () => {
  assert.deepEqual(
    comboStrategyEntries({ allocation: null, actionEvBb: null }, ["Check"]),
    [],
  );
  const [entry] = comboStrategyEntries(
    { allocation: [NaN, -0.1, 1.1, 0.0005], actionEvBb: null },
    ["Check", "Call", "Fold", "AllIn"],
  );
  assert.equal(entry.action, "AllIn");
  assert.equal(formatNodePercent(entry.frequency), "0.05%");
  assert.equal(formatNodePercent(null), "—");
  assert.equal(formatNodeEv(entry.evBb), "—");
  assert.equal(formatNodeEv(0), "0.00 bb");
});

test("日常 EV 和频率只在显示时归零，阈值和缺失值可区分", () => {
  for (const value of [-0.009999, -1e-12, -0, 0, 1e-12, 0.009999]) {
    assert.equal(resultEv(value), "0");
    assert.equal(formatNodeEv(value), "0.00 bb");
    assert.equal(resultEv(value, 3), "0.000");
  }
  assert.equal(resultEv(-0.01), "-0.01");
  assert.equal(formatNodeEv(0.01), "0.01 bb");
  assert.equal(resultEv(-1.23456), "-1.235");
  assert.equal(resultFrequency(0.00009999), "0%");
  assert.equal(resultFrequency(1e-12, 2), "0.00%");
  assert.equal(resultFrequency(0.0001), "0.01%");
  assert.equal(formatNodePercent(0.0001), "0.01%");
  assert.equal(resultFrequency(0.0002), "0.02%");
  assert.equal(resultFrequency(0.9998), "99.98%");
  for (const missing of [NaN, null, undefined, Infinity]) {
    assert.equal(resultEv(missing, 2, " bb"), "—");
    assert.equal(resultFrequency(missing), "—");
  }
});
