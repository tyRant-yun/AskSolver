# 查解、教学与反事实

## 节点证据

1. study.list 输入 {"offset":0,"limit":10}，按 total 翻页，核对 studyId、牌面、版本与 managed。标题可重名。各节点输入 {"studyId":"完整摘要","path":[]}，根从空数组开始。用 node.inspect 查看 kind、actor、board、actions、potBb 和 assessment。决策边追加实际从 0 开始的动作下标，发牌边追加具体牌如 "Tc"。逐步核对节点，终局不再追加。桌面版 node.locate 返回工作台内的 route。需要展示时按 show.md 使用 view.show。不要自己拼接端口或把页面的发牌序号传回 API。跨会话提供档案名、行动文字与 path。
2. combo.inspect 在节点参数上加 seat 和 combo，如 {"seat":1,"combo":"AsKd"}。range.report 只加 seat，返回 classes。核对行动席，按同一 actions 顺序读概率和 actionEv。只有相容联合到达为正的组合才适合解释。range 频率按相容联合到达加权，不把同牌类不同花色等权平均。缺失或 null 不等于零。用相同节点的 ev 与某动作 actionEv 之差估算改纯策略的局部代价，注明下游策略固定，不等于重新优化。不要从单个花色推断整类牌。
3. EV 为节点显示口径 bb，动作金额 cbb 除以 100，按实际底池重算百分比。EQ 与频率为 0 到 1 的 fraction；若用百分比乘 100，若用千分比乘 1000，两者均不改变原值。EQ 不等于 EV。已投入筹码、不同位置、上下游节点及居中质量指标的基准不同，不直接相减。混合概率可能对迭代、舍入和尺度敏感。整体半 NashConv 不是单手误差上界。
4. chance.report 仅在发牌节点取下一张牌的真实范围加权分布，检查每张概率和阻断。别把全范围条件分布说成已知英雄两张牌后的条件概率。沿关心的牌继续调用 combo.inspect，先排除与英雄冲突的牌。在单挑无额外已知死牌时，已知英雄组合的下一张特定牌概率可由相容对手权重推出。用发出这张牌后同一英雄的 opponentMass 除以发牌节点该组合 opponentMass，再除以 52 减当前公共牌数减双方四张底牌。只取紧邻的子节点，不能跨越行动。若做完整枚举，检查和为 1、加权 EV 与发牌节点相符。转牌/河牌有到达的决策节点可尝试 combo.contributions，输入同 combo.inspect 且 seat 必须在行动，核对分项与总值。分项 ev 已含到达和策略权重，应求和并核对 totalEv，不能当作纯选某动作的 EV。旧档或报告不支持时退回直接查节点和组合。
5. 教学可比较单手与整类、同线两种转牌、某尺寸下的跟弃 EV、不同对手回应。先给实测支持，再讲可能机制。没有摊牌或对手分组证据时，不能断言某注专为价值、保护或诈唬。

## 语义分组与配对对照

先查询 capabilities.get：新版本的 range.analyze 和 range.contrast 为只读操作，旧版本不存在时按上面逐节点读取且明确样本边界。两操作均需要真实 studyId、实际 path、seat；先核对节点、board、actor、actions。一个查询可用 groups（最多 8 组）或 left/right 指定群体，每组结构是 {"id":"group","filter":{"allOf":[]}}。allOf 是合取，空表示全范围；例如 {"kind":"hand-class","hands":["QJs","JTs"]}、{"kind":"combos","combos":["QsJs","QhJh"]}、{"kind":"flush-draw","street":"current","draw":"direct","suit":"s"}。翻牌来源使用 street:"flop-origin"，当街用 current，后门用 draw:"backdoor"。同一群体同时具备多个谓词不代表各群体互斥。sampleLimit 默认 4、最多 12，只取回答所需的代表组合。当前路径必须经实际行动索引和实体公共牌验证。

- 当前节点的相容联合质量 w = 自身到达 × 相容对手质量。组质量 Wg 与全范围已观察质量 Wall 分开：share = Wg/Wall；conditionalFrequency = sum(w*p)/Wg，observedRangeContribution = sum(w*p)/Wall，不能把组内频率当成整条行动分支份额。
- fixedActionEvBb = sum(w*actionEV)/Wg；selectionConditionedEvBb = sum(w*p*actionEV)/sum(w*p)。后者受实际选择策略影响，不能用来替代固定行动 EV、价值优化或全局可剥削度。缺正权重行的价值时不能声称完整平均；零分母不可用。
- 核对 coverage 的 physical、boardBlocked、legal、archivedLegal、absentLegal、positive、zeroReach 与 completeness。几何谓词只枚举当前合法组合，实体组合/牌类筛选可能包含物理阻断项。缺行与真零分开：样本 availability 为 absent 时 jointMass 是 null，blocked / zero-reach 是零；正但极小组合仍有到达，界面的近零淡化不改变计算。incomplete 时明确只讨论已观察范围，不能把缺失行当作零加入全范围。
- proof.identity 及 querySha256 绑定档案、实际节点、席位、菜单、编码和值状态。rootRelativeReach 是相对当前研究根且含发牌概率，与组内 share 不同。缺 sourceLineReach 时不猜原行动线。
- 默认不请求计算 EV/EQ（includeValues 可以省略）。新 Policy 策略档的 deferred 仍能提供策略/分类/到达；只在确需时显式 includeValues:true，尊重本机求值预算，固定策略评估不是重训。MetricNumber 只有 state:"ready" 的 0 是真正零，deferred/absent/error 的 value 为 null，sourceQuality 独立于该状态。
- range.contrast 再加 match（none / same-ranks / same-ranks-and-current-made）与 matchedWeight（own-reach / common-min；none 只允许 own-reach）。两组整体各自按联合到达权重；配对共同权重取左右较小的质量，报告配对数、未配对数、匹配质量与频率差。relation 为 same-node-descriptive-not-causal。不得用同牌面不同 path 或不同席位作为同节点配对，不将配对差异直接说成因果。要追溯之前的到达及行动另用 range.lineage。

## Node Lock

先确认需要可导航的河牌派生档，还是想在同一窗口比较两种策略。两者均保留原档，固定观察根之前的到达。仅接受已登记、可读的 `policy-lossless-1` 原始精确策略，编码为 `raw-average-fp32`。旧值档、量化档、已锁定的派生档不能作为新锁定来源。不要传 `referencePolicy`。

用户在桌面开启计算权限后，带 `studyId` 重查 `capabilities.get` 和 `node.inspect`。核对窗口根 `root`、锁定点 `path` 的到达、行动席、牌面和原始动作顺序。两条路径均从原档根算起，`root` 是 `path` 的前缀。要观察首注变化，从下注前开始重算。先做 `constraint.preview`，核对计划、来源、资源与用户预算，再按主流程提交。无法完整展开、超预算或缺少授权时停下说明。

### 配对报告

- 翻牌、转牌、河牌均先核对 `lock.paired.version` 和目标节点的 `lockReference.paired` 同为 `node-lock/2`。只读授权不显示这项能力。翻牌和转牌的 `lockReference.policy` 可能是 `unsupported`，这个字段只判断普通河牌派生档。双人、等有效后手、无抽水，原档来源为 CPU（`cpu-physical-average/2`）或 Resident（`resident-policy/1`），窗口使用 CPU FP64。检查 `qualityBasis`，原始 GPU 检查点缺少质量评价时不能由窗口诊断推定收敛。
- `paired.policySha256` 取自 `lockReference.sourcePolicySha256`，与档案 `studyId` 分开核对。照录锁点 `actor` 和完整有序 `actions`。只用 `manual.rows`，按规范实体组合和原动作名指定 0–1 的频率。可锁部分动作，全填时总和为 1。额外锁点 `extra` 逐点填 path、actor、actions、rows，限同席且不重复。共最多 8 个锁点，`observe` 最多 8 条附加观察路径，每条路径最多 24 步。没有附加项时传空数组。
- 以下只演示 `constraint.preview` 结构。将两个示例摘要换成实际回执，逐项确认动作下标 1 后轮到 IP 且菜单恰为 fold、call，组合可达，用户明确要求该频率和实验模式。

```json
{
  "studyId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "root":[],"path":[1],"rounds":1,"mode":"response",
  "rule":{"kind":"manual","rows":{"9hTd":{"fold":0.75}}},
  "paired":{
    "version":"node-lock/2",
    "policySha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "actor":1,"actions":["fold","call"],"extra":[],"observe":[],"targetPctPot":0.1
  }
}
```

- `response` 固定原对手与干预后对手，各求一次最佳回应，`rounds:1`。区分 `responseComparison.adaptationBb`（面对同一改动对手的调整收益）与 `deltaBb`（未锁席 locked 减 baseline）。`equilibrium` 在同窗分别重求无锁和受限策略，最多 4096 轮。核对 `bothMet` 和 `deltaBoundsBb`，区间含零时不判定利弊。
- 成功后核对 `job.get` 的 `result.version`、原档和路径、引擎与证据摘要。收益以匹配底池平分为零点，勿叠加局部差值。区分 `source` 原策略、`fixed` 只替换锁定行和两侧计算结果。零到达时不解释条件 EV。报告没有新 `studyId`，不能用 `node.compare` 或 `view.show` 当作派生档。

### 河牌派生档

- 需要 `lock.policyWindow` 为 `policy-explicit-river-window/1`，观察根和锁定点均在河牌，`lockReference.policy` 为 `exact`，省略 `paired`。最多 1000 轮。例如根在河牌、动作 1 为目标下注时，`constraint.preview` 可用 `{"studyId":"原摘要","root":[],"path":[1],"rounds":80,"mode":"equilibrium","rule":{"kind":"aggregate","action":"fold","deltaPp":8}}`。
- aggregate 仅支持 equilibrium，按原相容联合到达调整百分点。ev 另加正 temperature，与节点底池相乘决定损失尺度。manual 用实体组合和原动作名填完整分布。区分受限均衡 equilibrium 和固定对手回应 response，检查 frozenAncestors。
- 成功后将原档窗口根与派生档根 `[]` 做 `node.compare`，原档在前并要求 `requireRelation:"direct-derivation"`。遇到 INCOMPARABLE 停止归因。核对 `result.quality.solution.targets` 中的 reference（原频率）、target（要求）、onReference（原到达下实现值）和 achieved（新到达下频率）。用同窗同预算的零偏差重算区分重算漂移，额外计算仍需授权。详见[桌面联动](show.md)。
