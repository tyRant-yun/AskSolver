# 河牌节点锁定 · River Node Lock

[J♠ 7♦ 2♣ 9♥ 4♠ · 结果截图 / Results](../media/v0.2.0/river-lock.png) · [派生策略 / Derived strategy](../media/v0.2.0/river-strategy.png) · [English](#english)

如果 IP 面对 75% 底池下注时多弃 10 个百分点，OOP 会更常下注吗？这组自设范围下，OOP 首注从 **22.482% 升至 52.012%**，河牌起点的范围 EV 增加 **0.4559 bb**。

| 指标 / Metric | 原解 / Original | 派生解 / Derived |
| --- | ---: | ---: |
| OOP 下注 15 bb / Bet 15 bb | 22.482% | 52.012% |
| OOP 过牌 / Check | 77.518% | 47.988% |
| OOP 起点 EV / Root EV | 9.1804 bb | 9.6363 bb |
| IP 起点 EV / Root EV | 10.8196 bb | 10.3637 bb |
| IP 弃牌，按原到达加权 / Fold on original reach | 45.433% | 55.433% |
| IP 弃牌，按各自到达加权 / Fold on each solution’s reach | 45.433% | 53.529% |

**为什么实际只多弃了 8.096 个百分点？** 锁定目标按原解中能同时出现的双方手牌组合加权。重算后，OOP 拿去下注的手牌变了，受卡牌阻断影响，IP 各组合在这个节点的权重也变了。用新权重统计，弃牌率是 53.529%。

## 复现步骤

1. 在 Riverline v0.2.0 CPU 版用下方参数新建单挑河牌树。底池 20 bb，双方剩余 80 bb，双方都只能下 75% 底池，加注只允许全下一次。去除公共牌阻断后，OOP 有 171 个组合，IP 有 160 个。
2. 打开原解，选择 OOP 下注 15 bb。此时轮到 IP，底池为 35 bb。点「节点锁定」→「总频率」，把观察根设为「河牌起点」，选择「受限均衡」，弃牌调整填 `10`，轮数填 `1000`。预览约束后提交实验。
3. 在「观察根比较」读首注频率和 EV，切到「锁点比较」核对实际弃牌率。若用 [CLI 或 MCP](../research-agent.md)，对应路径是 `root=[]`、`path=[1]`。动作金额以 cbb 计，100 cbb = 1 bb。表中 EV 取自 `node.compare` 的显示值。

原解在第 130 轮达到训练估计阈值（0.926928 cbb ≤ 1 cbb），存档通过审计，参考策略为 `raw-average-fp32`。派生解的半 NashConv 占起始底池的 0.11622%，解除约束后为 11.97088%。这些数值只描述这棵树和这组范围，不能证明无约束均衡或预测实战收益。

## English

When IP folds more often to a 75% pot bet, how does OOP adjust? In this example OOP bets **52.012%** of the time, up from **22.482%**, and gains **0.4559 bb** in range EV at the river root.

**Why does IP fold only 8.096 percentage points more often?** The lock adds 10 percentage points using the original weights of compatible hand pairs. OOP now bets a different mix of hands. Card removal changes how often each IP hand faces that bet. IP folds **55.433%** under the original weights and **53.529%** under the new ones.

1. In Riverline v0.2.0 CPU, build the heads-up river tree below. Start with 20 bb in the pot and 80 bb behind. Either player can bet 75% pot. Allow one all-in raise. The example ranges leave 171 OOP and 160 IP combos after board removal.
2. In the original solution, choose OOP’s 15 bb bet. IP now acts with 35 bb in the pot. Open **Node Lock** (节点锁定), select aggregate frequency (总频率) and restricted equilibrium (受限均衡). Start at the river root (河牌起点), before OOP bets. Increase fold by `10` percentage points, set `1000` rounds, preview and submit.
3. Read the opening bet frequency and EV in the root comparison (观察根比较). Check IP’s actual fold rate in the lock comparison (锁点比较). For [CLI or MCP](../research-agent.md), use `root=[]` and `path=[1]`. Action amounts are in cbb, where 100 cbb = 1 bb. The table uses display EV from `node.compare`.

The original solve reached its training estimate target at round 130 (0.926928 cbb ≤ 1 cbb). The archive passed its audit and stores the reference as `raw-average-fp32`. Half NashConv for the derived strategy was 0.11622% of the starting pot under the constraint and 11.97088% with it lifted. The EV change applies only to this tree and these ranges. It does not establish an unrestricted equilibrium or predict live winnings.

## 建树输入 / Solve input

`solve.preview` · Riverline v0.2.0 CPU · `d325c8e1e316a6847c87c3e783169c17bbf29dd0`

```json
{
  "kind": "solve",
  "name": "River · J72 9 4",
  "board": ["Js", "7d", "2c", "9h", "4s"],
  "ranges": {
    "kind": "explicit",
    "oop": "AA,KK,QQ,JJ,TT,99,88,77,66,55,44,22,AKs,AQs,AJs,ATs,A9s,A7s,A5s,KQs,KJs,KTs,QJs,QTs,JTs,J9s,T9s,T8s,98s,87s,86s,76s,65s,AKo,AQo,AJo,KJo",
    "ip": "QQ,JJ,TT,99,88,77,66,55,44,22,AQs,AJs,ATs,A9s,A7s,A5s,KQs,KJs,KTs,K9s,QJs,QTs,Q9s,JTs,J9s,T9s,T8s,98s,97s,87s,86s,76s,65s,AQo,AJo,KJo,QJo"
  },
  "potBb": 20,
  "stackBb": 80,
  "streets": [
    {"oopBetsPct": [75], "ipBetsPct": [75], "raiseCap": 1, "raises": ["jam"]}
  ],
  "mode": "full",
  "bits": 32,
  "threads": 1,
  "rounds": 1000,
  "maxSeconds": 60,
  "targetPctPot": 0.05,
  "audit": true
}
```
