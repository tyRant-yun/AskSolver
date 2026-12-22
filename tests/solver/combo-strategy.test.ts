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
  assert.equal(formatNodePercent(entry.frequency), "<0.1%");
  assert.equal(formatNodePercent(null), "—");
  assert.equal(formatNodeEv(entry.evBb), "—");
  assert.equal(formatNodeEv(0), "0.00 bb");
});
