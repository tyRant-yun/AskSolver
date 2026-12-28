# 从历史到求解

## 还原局面

桌上人数只作背景。这里只解单挑翻后，seat 0 为 OOP，1 为 IP。三人仍在池、不同街投入不齐、边池或需要翻前均衡时先明确能力边界。按行动回放计算当前底池 potBb（含已弃牌者死钱，不重复计入已补足的盲注）和有效剩余 stackBb（双方剩余较小值）。核对是加到还是再加。无抽水与前注、SB 弃牌且 BTN 和 BB 各投入 X 时，底池为 2X + 0.5。别把初始筹码传作后手。本接口无额外抽水设置。公共牌按发出次序，每张用 T 表十，花色 c/d/h/s。英雄手牌只用于检查与查解，保留完整双方范围。

range.preview 输入仅含 board、ranges 和可选 hero，格式见下方。ranges 有四种。复杂极化与多步条件分配用 [line](line.md)。其他写法适合以下情况。

- 直接给翻后到达范围时用 explicit。键为 oop 和 ip，值为逗号分隔的牌类或实体组合，如 AA,AKs:50,AQo,8c8d。权重这里按百分数。不要重叠列牌，尽量展开区间。
- OOP 3bet 后 IP 按绝对分位带跟注时，用 {"kind":"threeBetBands","openPct":50,"threeBetTopPct":20,"threeBetMixPct":80,"continueTopPct":30,"fourBetTopPct":5,"fourBetMixPct":90}。IP 用全部起手牌中前 30% 继续，前 5% 以 90% 频率 4bet，余下 10% 跟，5% 到 30% 全跟。逐手扣除 4bet 后跟注量为全部牌的 25.5%，即开池量的 51%。旧版没有此模式时用 threeBet 按 all 换算总量并注明边界近似。只说跟 30% 时必须先问分母，不能自行理解为前 30% 继续。
- 只有 OOP 3bet、IP 开池后跟注时可用 {"kind":"threeBet","openPct":42,"threeBetTopPct":12,"threeBetMixPct":75,"callBasis":"open","callPct":35,"fourBetTopPct":4,"fourBetMixPct":65}。Top 是全部 1326 实体组合中最强候选带的占比，Mix 是候选带内每手的动作百分比。不要把“大多”默认为 100%，也不要把带宽直接当总频率。callBasis 为 open 时跟注量等于开池量乘跟注率，为 all 时分母是全部组合。若用户按扣除 4bet 后的剩余量描述，先显式换算。说明不同口径会改变哪些牌进池。用户只给总频率时，给出可调整的建模假设。
- 产品用范围编辑器的线性启发排序，IP 从开池逐组合扣 4bet 后由强到弱补足跟注，剩余弃牌。它不能由频率唯一恢复真实范围。偏极化、指定诈唬或其他位置关系用 explicit。核验 actions 中 open≈fourBet+call+fold 的加权组合，threeBet 属于另一席。核对阻断前后双方数量、hero.weight 与兼容性。冲突、负余量、零权重或无相容手牌时停下修正，不擅自替换花色或强塞手牌。

## 设计菜单

下面是从转牌开始的 solve.preview 完整输入示例，仅演示格式。range.preview 取其 board、ranges、hero 子集。

```json
{"kind":"solve","name":"Turn demo","board":["Ks","9c","4d","2c"],
 "hero":{"seat":0,"combo":"AsAh"},
 "ranges":{"kind":"explicit","oop":"AA,QQ:50,AKs,98s","ip":"JJ,TT,KQs"},
 "potBb":18,"stackBb":41,
 "streets":[{"oopBetsPct":[40,90],"ipBetsPct":[60],"raiseCap":1,"raises":["2.5x"]},
            {"oopBetsPct":[75],"ipBetsPct":[75],"raiseCap":1,"raises":["jam"]}],
 "mode":"compact","bits":32,"threads":4,"rounds":80,"maxSeconds":60,"targetPctPot":0.5,"audit":false,
 "targetIntent":{"profile":"policy-lossless-1","audit":"writer-and-index","qualityAudit":false}}
```

- 从当前街到河牌逐街恰好一项。各席下注数组用数字百分比，每席最多 8 档（0.01%–1000%，最多两位小数）。双方相同可用 raises；不同时须同时填 oopRaises 与 ipRaises（不能与 raises 混用），每席最多 8 档，空数组表示该席不开加注。例如 {"oopBetsPct":[33],"ipBetsPct":[75],"raiseCap":2,"oopRaises":["60%","jam"],"ipRaises":["2.5x"]}。百分比是跟注后底池的加注增量，倍数为加注至对方本街已投入额的倍数（大于 1 至 10）。这只是 CPU 输入上限，树资源仍须预检；并非 GPU 能力承诺。raiseCap 为 0 时传 []，启用时 1–4，支持倍数、百分数字符串或 jam。用 SPR 和问题选择尺寸，关注小注与极化等真实选择，避免无意义穷举。筹码截断可能合并尺度，以 node.inspect 为准。
- 开启计算权限后先用 `capabilities.get` 核实 `solve.storage.profile` 为 `policy-lossless-1` 且 `startStreets` 含本次起始街。新建 CPU 研究必须按示例传 `mode:"compact"`、`audit:false` 和完整 `targetIntent`。这里保存完整策略，EV/EQ 按需读取。勿请求旧值档或省略存储意图。若需独立复核存档字节，在预算和授权允许时将 `targetIntent.audit` 改为 `independent-full`，仍保留 `qualityAudit:false`。写档校验不能证明收敛。
- bits 为 16 或 32。线程数不超机器上限与 32，训练 1–1000 轮，maxSeconds 为 1–600 秒。targetPctPot 是占底池百分数，取整到 cbb 后看 cost.targetCbb 和 effectiveTargetPctPot，过小可能变成 0。halfCbb / potBb 为实测底池百分数。收敛判断以实际回执为准。
- 需调整时至少预检两个有意义的方案，列出变化、节点数、峰值内存 ram 与可用 room、预计档案 estimate 和临时峰值 disk，字节除以 2^20 得 MiB。估算会有偏差，应留出余量，不能把预计档案字节当作硬上限。检查 cost.blocked 为空及用户预算，再提交选中的那份预览。不得把删尺寸后的树说成原树。
