# Range Studio 反击参数校准：独立研究阶段（不进入正式 UI）

## 结论

1. 保留恢复原型连续范围生成（smoothstep + 实体容量求根），不要用新拟合覆盖整个 Range Studio。真实弱参考的留出数据证明旧生成更好。
2. 反击拆分应独立于单一“牌力强度”排序。新原型将价值、阻断/可玩性、中间牌的跟注倾向和动作上下文分开，以可编辑的单调曲线分配同一继续范围。能表现强牌分流、慢打/阻断、保留中段，但并非均衡求解。
3. 有合法来源的真实策略直接回放，未知保持未知；需要调整的才采用明确标记的模型 profile。当前弱数据拟合只值得作为可选研究参考，**不进入默认GTO、不接正式 UI、不发版**。用户截图的 AA6/KK10/AKs17 是形态目标，不是要硬编码的策略标签。

## 来源审计

唯一用于实际拟合的数据是 [GTO Lab](https://github.com/alfredzimmer/gto-lab)，pin **1a5b8bc75efbc004779bc3af0e44186a972b4d79**，[MIT license](https://github.com/alfredzimmer/gto-lab/blob/1a5b8bc75efbc004779bc3af0e44186a972b4d79/LICENSE)，作者 Alfred Zimmer, Joey Xu。数据文件 [solver/poker_solver/preflop/preflop_6max.json](https://github.com/alfredzimmer/gto-lab/blob/1a5b8bc75efbc004779bc3af0e44186a972b4d79/solver/poker_solver/preflop/preflop_6max.json)，821975 B SHA256 80dfae138fb85fbd046edcac0603a0526b6dbb1cb86280ab48ac0a66ac88cb7c。
从其 [game.py](https://github.com/alfredzimmer/gto-lab/blob/1a5b8bc75efbc004779bc3af0e44186a972b4d79/solver/poker_solver/preflop/game.py) 和 JSON核查：6-max，100bb，SB/BB 0.5/1，模型无ante/rake（不是指定平台真实抽水环境），非SB开池2.5，SB3，3bet IP×3/OOP×4，4bet×2.3，2000迭代。配置中有按牌类/位置拟合的equity-realization因素，不是对无限真实翻后游戏求解；[验证文档](https://github.com/alfredzimmer/gto-lab/blob/1a5b8bc75efbc004779bc3af0e44186a972b4d79/solver/VERIFICATION.md) 也指出折叠玩家阻断忽略、多人CFR无Nash保证、未建模部分动作。JSON中抽象模型 NashConv 0.0000387433bb 仅源作者报告，不是本研究复跑证据，更不是实际无限德州均衡证明。
未使用：TexasSolverGPU历史范围的原来源和抽水未知，[issue 11](https://github.com/bupticybee/TexasSolverGPU/issues/11)维护者亦未能确认；poker-practice的 [数据说明](https://github.com/jensbaagaard/poker-practice/blob/main/data/openSourcePokerData/README.md) 表示从App bundle提取，原始权利/抽水未核实；GTO Wizard转录、付费库等直接排除。从不调用其服务或抓取付费策略。未读用户档，实际HU 100bb经认证数据未获授权/找到，所以HU仅公开自定义合成性质测试，绝不称HU校准完成。

## 算法与源代码候选

新增纯函数 src/modules/analysis/range-studio-calibration.ts，依赖既有 handClasses、RangeWeights、weightedCombos 与 recovery ReactionSplit。没有改变任何UI/产品接入/旧默认。

- h的feature根据pair强度、高低点、同花、连接、价值强度、wheel Ace/低同花K阻断候选、mid-call倾向，以及位置/动作/压力区分。它们是**可调整形态参数**不是计算权益或EV。linear侧重价值；polar使最强value和合理blocker-候选反击优先而中间对子/中同花大牌更多留在Call；condensed独立候选，不把所有强手删掉。必须支持按场景换shape，不以一刀切假设强迫真实数据呈极化。
- 对每个牌类 score s、正宽度 w、上下限 l/u，令 q(λ)=l+(u−l)·clip[(sigmoid((s+λ)/w)−ε)/(1−2ε)]，ε=1e−4。物理容量 B_h 乘 q，固定参数下对λ单调，用64轮二分匹配目标加权组合。边界精确归零/满容量，宽度和分数可单手覆盖；用户调强牌慢打相当于 lowering the raise cap。
- splitScoredMass 对用户冻结的继续范围 C 生成 R=C×q 和 Call=C−R，保留每个花色来源权重。目标支持全牌1326或C的百分比，二者不可混；慢打全局/手级floor精确限制上限，超出拒绝；沿用旧 commitReactionSplit 原子应用同席兄弟动作。将单动作容量误当继续范围/未应用preview替换existing sibling的风险仍属于后续产品接入门禁，本研究无UI。
- fittedCurves 接受严格带source SHA、stage/objective、桌型、stack、rake、ante、具体合法opening/3bet/4bet尺寸的 weak-reference-fit profile；不允许匹配失败回退到另场景。参数包括feature系数、逐类 pooled classScores 和 observedSupport。零支持保持可显示未知的标记，而不是“已证实该手不反击”。模型对未知类的 prior 明确是弱推断。
- replayExactReaction 仅校验并复现用户授权的精确C/R/Call三张权重表，不平滑真实0/1、不再次乘上游权重；后续业务adapter必须绑定真实 source/node/context identity 和 digest（该保护没有在本研究假装完成）。不允许缺失数据自动当真实0频。
- 原有 continuous generator 已通过旧11单位测试并在弱参考留出更好，正式应用保留原算法。新 generic allocator 是研究工具/显式profile能力，不是默认替代。

## 留出实验方法

scripts/range-studio-calibration-export.ts 只读冻结JSON：125个源决策节点，排除78条不同路径/未建模5bet（含先call/Squeeze）、12 rare/untrained；对实际参与节点按同一实体牌的本席上游频率逐步乘入。原始每手行动频率最大和残差1e−5（源序列化舍入），仅在≤3e−5时归一，超出直接拒绝。五类目标共64个场景观测：open5；面对open继续15/反击14（1个反击质量退化跳过）；面对3bet继续15/反击15。target是源给定加权组合总量，因此评价范围的**组分分布**，不评价模型能否独立预测真实目标百分比。

对照：恢复原型 old-linear/old-polar/old-condensed，同物理C/同质量；新 heuristic shape；特征校准；逐牌类 pooled校准。校准分外层按整个 opener （所有该开池位后续节点一起留出），不在同一条行动线随机拆169格泄漏。特征fit使用正则化二元CE，公共mass截距以目标固定；每手pooled模型用同源观察累积 (S_h, R_h)，q=(R_h+α·mean_q)/(S_h+α)，用logit(q)为分数、质量offset修正。α候选0.03/0.25/1只在外层训练集合内部按opener留出选择；所有外折选0.03。本研究在试验过程探索方法（不是事先注册的最终科学比较），因此独立未见源仍是下一阶段必要项。

指标：每场景 WMAE(pp)=100×Σphysical_count×|预测累计权重−参考累计权重| / 输入容量质量，reaction的容量是实际固定继续C；raw L1/2就是需移动改正的加权组合数。报告逐节点平均、pooled、最坏场景；不是EV、exploitability或实际胜率。

## 外层留出结果（WMAE百分点，越低越好）

|目标|场景|恢复旧最优shape|新启发式/近似feature fit|逐类 pooled fit|结论|
|---|---:|---:|---:|---:|---|
|Open attack|5|5.30 linear|22.16 linear / 17.35 feature|12.97|保留旧连续生成|
|vs open继续|15|8.85 linear|18.52 linear / 17.03 feature|11.62|保留旧|
|vs 3bet继续|15|14.44 linear|30.78 linear / 25.88 feature|21.23|保留旧|
|vs open反击|14|22.54 linear|26.63 linear /36.28 polar /23.00 feature|16.59|同源组分拟合误差相对下降26.4%|
|vs 3bet反击|15|18.94 polar|14.69 linear /14.81 polar /13.96 feature|9.03|同源组分拟合误差相对下降52.3%|

反击的 pooled WMAE 17.52 / 10.63pp；每场平均移动组合30.85 / 10.95，仍有显著偏差；最坏是SB→BB节点25.40pp和SB面对BB 3bet23.89pp。后者部分外折中有89–109个牌类从未出现在训练继续范围；这正是不能假装全覆盖的原因。vs 3bet continuar最坏46.90pp，更不能强行替换生成。源本身许多AA/JJ/TT纯3bet、A5s纯call，解释新极化启发式对该弱源WMAE较差，并不证成或否定用户想要的极化形态。不同source/rake/位置可能相反，应允许并标记不同条件。

## 独立形态实验（非GTO）

使用4种合理合成场景：HU SB vs BB 60%继续、6max UTG vs BB 24%、BTN vs BB 48%、CO面对BTN 3bet（先28%开池后12%继续，确保同席上游容量）。攻击目标0.1/1/2/6/11/12/50%，反击占继续0/5/10/20/30/50/70%，慢打floor5/15/20%。

同源源C=636.48组、反击20% C=127.296/跟注509.184组，slowplay15%，BTN vs BB合成形态：

|手牌|旧剩余跟注%|新启发式剩余跟注%|
|---|---:|---:|
|AA|21.04|15.00|
|KK|23.98|15.44|
|AKs|26.09|15.33|
|QQ|26.57|44.36|
|JJ|18.11|85.11|
|TT|23.35|91.93|
|KQs|31.23|48.30|
|KJs|65.57|86.33|
|A5s|21.45|4.26|
|76s|58.89|74.14|

新phi反击从价值与阻断两个方向分流，JJ/TT保留相对多，而AA仍有可调慢打；没有硬编码用户示意的6/10/17，也没有固定极化诈唬配额。高反击目标会接近容量上限，若floor导致某些较强手牌更早饱和，则其他中等牌的反击可能后来超过；这是数学上slowplay约束与总目标的实际trade-off，不能把排序永远写成硬断言。物理支持太小、不可达目标、NaN/未知源/格式错误都明确失败。

新攻击0.1%时AA仅2.79%且若干边缘极低频，是不够紧的负例（旧smoothstep更集中）；1%时AA99.86%，KK14.53%，AKs21.39%，JJ2.66%，TT1.81%；11→12时JJ49.90→53.34%、TT36.59→39.71%、KQs74.88→77.64%、KJs50.41→53.75%，不同速度连续。说明个人曲线参数可表达机制，但不代表需要替换旧攻击算法。

## 验收和接入建议

- 15/15纯数值测试通过（恢复11、研究4，4新测试组覆盖多场景1326物理组合、0..100目标、上游权重、slowplay、单手override、同源补集、身份和超预算负例）。TypeScript typecheck通过。没有求解器运行、没有真钱/付费模型、没有正式UI宣称。
- 跨实现核验：Python训练输出每个外层profile，由真正拟接的TypeScript fittedCurves/allocateScoreMass在64个留出观测、两模式共128上下文逐169类读取，21,632类权重，最大绝对差3.89e−15；质量误差<1e−8组合。确保数据fit脚本与产品后续接入数学实现一致，而不是另一条测试链。
- 推荐下一阶段：先以恢复生成 + 新极化启发式反击为明确可编辑的研究模式，用户见到原型形态并作决定。持久化profile/2的手级score/width/slowplay/场景、源weights与id/hash。真实匹配的策略支持精确重放；弱参考 pooled只进入研究选择，注明同源有限验证/未见支持。产品/AI/CLI/MCP复用唯一 domain service。真实授权HU/多源6max数据、不同rake/深度留出、真实渲染与求解输入回读之后才可说产品验收。
- 不改变当前正式产品，不发版，不把运行成功等同策略变好。

复现命令（在 recovered research worktree，固定原始MIT JSON SHA）：
  node --import tsx scripts/range-studio-calibration-export.ts <source.json> observations.json
  OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 python scripts/range-studio-calibration-fit.py observations.json heldout.json
  node --import tsx scripts/range-studio-calibration-parity.ts observations.json heldout.json parity.json
  node --import tsx scripts/range-studio-calibration-trends.ts trends.json
  node --import tsx --test tests/game/range-studio-calibration.test.ts tests/game/range-studio-profile.test.ts tests/game/range-studio-reaction.test.ts
  npm run typecheck

Python仅离线小样本拟合，SciPy/Numpy不成为产品依赖。源数据未纳入产品仓库；原作者MIT许可证随源研究输入保留。
