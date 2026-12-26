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

支持资源预检通过且可完整回读的受管理翻后窗口，上游到达固定。想观察我方首注变化，root 取下注前的河牌节点，path 取对手面对该下注的决策节点，两者均从原始研究根算起。要检验更早街的偏差，回到对应原始节点另行预览；没有完整后续街或超预算不能省略分支，不能用局部结果代替整树。

- 先查两处 node.inspect。lockReference.policy 为 exact 时省略 referencePolicy。decoded 需说明量化策略并获用户明确接受，才填 referencePolicy 为 decoded。unsupported 或缺失停在读解。检查菜单确有目标动作。
- constraint.preview 示例（仅适用根在河牌、动作 1 为目标下注），{"studyId":"原摘要","root":[],"path":[1],"rounds":80,"mode":"equilibrium","rule":{"kind":"aggregate","action":"fold","deltaPp":8}}。aggregate 按原相容联合到达调整百分点，重算后实际到达下的频率可能不同。ev 规则另加正的 temperature 按损失分配。manual 规则用 rows 映射实体组合到各动作概率，按 0–1 填完整分布。不要把全范围偏差直接平摊给每手。区分 equilibrium 受限均衡和 response 对固定策略求回应。aggregate 只支持 equilibrium。aggregate 或 response 时检查 frozenAncestors，说明为保持基准到达冻结了哪些同席前序决策。
- 按 combo.inspect 响应里规范化后的 combo 作为手填键，actions 的原始标签作为列名，别写翻译后的名称。ev 的 temperature 与节点底池相乘决定损失尺度，不能自行把它当成 bb。response 返回的是固定策略回应，核对实际轮次及 responseComparison 的 seat。原树若是量化编码，referencePolicy 只在已明确获准后添加。
- 先检查预览可行性与实际变化，再按主流程提交。对照最好用同窗、同算法、同预算的零偏差，分开报告重算漂移。node.compare 输入 studyId、path、otherStudyId、otherPath，派生根用 otherPath:[]，原节点用 path:原窗口根。先核对来源、菜单、范围和质量，INCOMPARABLE 时停下解释。频率差报百分点，EV 差报 bb，分别说明约束内外偏差。
- 读 result.quality.solution.targets 中的 reference（原频率）、target（要求）、onReference（原到达下实现值）和 achieved（调整到达下频率）。零偏差也会产生局部重算漂移。分别拿原档与每个派生做 node.compare，确认两次 before 是同一基准、同窗同参数，再用两个 after 算实验差。不要把任意两个兄弟档强塞给比较工具。用 [桌面联动](show.md) 讲解单个派生档时说明画面和实验差的基准。
