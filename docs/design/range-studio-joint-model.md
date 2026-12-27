# Range Studio 联合分配的证据与边界

## 适用范围

版本 `six-max-joint/1` 只给出可编辑的、弱参考校准的启发式权重，用户给定总量。适用于 6max、100bb、无抽水和前注、后位开池对盲位、凝聚跟注加线性或极化反击同时争用同一组合时。金额均是该席本街累计投入，1bb 等于 100 cbb。覆盖的路径如下。

|开池方|响应方|面对开池时的开池、3-bet|开池者面对 3-bet 时再要求的 4-bet|
|---|---|---|---|
|CO 或 BTN|SB 或 BB|2.5 → 10 或 2.5 → 11.5|分别为 23 或 25.5|
|SB|BB|3 → 9|20.7 或 23.5|

10 → 24 下的 4-bet 决策仍用原启发式。HU、九人桌、其他深度和额度、隔离加注、挤压、面对 4-bet、手动激活或反击曲线、固定继续范围后的手调不套此校准。前面有冷跟的桌面不能当作无人跟注。未知抽水和实现权益不外推，原实验只比较零抽水与零前注。后续[范围校准复核](range-calibration.md)增加了前注压力测试，含费用场景仍不套用此校准。手绘或导入可以直接保留纯动作和小数。任何来源都不自动成为精确解、训练评分或 Bot 策略。

[上一轮](range-studio-calibration-research.md) 已发现将单动作弱拟合全面替换原曲线会退化。这里复用原容量、激活及单动作分配，只解决两个竞争目标的组成。对比基线是含 A13 的 `331b2f4ca7f4d647315341b267e22bc7a081affb`。

## 来源与授权

仅使用固定版本公开的模型输出，无平台玩家数据、付费图表或转录素材。程序只携带在本地估计的系数，样本和外部解码程序不随产品分发。文件的 SHA-256 及字段断言由[抽取脚本](../../scripts/range-research-samples.mjs)校验。以下都按 0.5/1bb、无前注和零抽水比较，未得到可核权的非零抽水同合同样本。不得用缺失数据补零。

- [Zimmer 与 Xu 的表](https://github.com/alfredzimmer/gto-lab/blob/1a5b8bc75efbc004779bc3af0e44186a972b4d79/solver/poker_solver/preflop/preflop_6max.json) 及 [MIT 许可](https://github.com/alfredzimmer/gto-lab/blob/1a5b8bc75efbc004779bc3af0e44186a972b4d79/LICENSE)。用于拟合和按开池位置留出。100bb 六人桌，2,000 轮，非 SB 开 2.5、SB 开 3，3-bet 有利位置 3 倍、不利位置 4 倍，4-bet 2.3 倍。只取明确已训练、非稀有的节点。[实现](https://github.com/alfredzimmer/gto-lab/blob/1a5b8bc75efbc004779bc3af0e44186a972b4d79/solver/poker_solver/preflop/game.py)按位置和手牌近似实现权益，[验证说明](https://github.com/alfredzimmer/gto-lab/blob/1a5b8bc75efbc004779bc3af0e44186a972b4d79/solver/VERIFICATION.md)指出忽略已弃牌者的阻断等限制。
- [SolomonLoveOrange 的独立表](https://github.com/SolomonLoveOrange/poker-gto-lab/blob/6df05e9035528ebb0fd749ea368887959749f52b/data/table6.bin) 及 [MIT 许可](https://github.com/SolomonLoveOrange/poker-gto-lab/blob/6df05e9035528ebb0fd749ea368887959749f52b/LICENSE)。整源不参与拟合，用于外部比较和决定启用范围。100bb 六人桌，16,137 节点，0.5 个百分点量化。[模型说明](https://github.com/SolomonLoveOrange/poker-gto-lab/blob/6df05e9035528ebb0fd749ea368887959749f52b/docs/how-it-works.md#the-preflop-table)中的实现权益来自有限翻牌和位置代理，4-bet 底池用简化位置优势，含全下。BTN 2.5 → BB 11.5 → BTN 25.5，不能当作 10 → 24 的同额精确参考。
- [ashen 的 HU 数据清单](https://github.com/cRITlamb/poker_solver/blob/f78f1b2bc338dd8cbb5226ecb8398bbdb3635676/assets/blueprints/manifest.json) 及 [MIT 许可](https://github.com/cRITlamb/poker_solver/blob/f78f1b2bc338dd8cbb5226ecb8398bbdb3635676/LICENSE)。按清单验证解压后哈希。20、60、150bb 探索，40、100、200bb 留出。25,000 轮，终局精度未给出。2、3、4、5bb 开池，每个再加注和全下分开记，只有摊牌近似。无 2.5bb，无单额度同口径，未采用 HU 拟合。
- [GTOpen 九人桌平均值](https://github.com/MatthewPDingle/GTOpen/blob/cce623385cd9bf05868a8c05e0715b678b62ad06/crates/solver/src/preflop/reference.rs) 及 [Apache 2.0 许可](https://github.com/MatthewPDingle/GTOpen/blob/cce623385cd9bf05868a8c05e0715b678b62ad06/LICENSE)。[生成方式](https://github.com/MatthewPDingle/GTOpen/blob/cce623385cd9bf05868a8c05e0715b678b62ad06/crates/solver/examples/reference_order.rs)为 100bb、开 2.5、普通再加 3 倍、600 轮，关闭牌移除。8 个开池位和 36 个冷防守组合只提供平均值，3-bet 分数含全下。仅作两行总体形态对照，不能还原任一位置。

## 模型与比较

先还原该席在各先前动作上的到达概率，不能额外乘对手频率。每个节点固定参考的同一上游和同一目标量，按 169 类中的 6、4、12 个真实组合加权。HU 未选额度和全下均留在剩余量中，不算作弃牌，多个额度切片相互相关。六人桌两来源各有 5 个开池、15 个冷防守、15 个面对 3-bet、15 个面对 4-bet。HU 24、94、283 个相应切片，九人桌 2 行，共 503 行。

[训练和评估](../../scripts/range-research-compare.mjs)在每个节点单独求目标截距，用岭惩罚的条件逻辑回归依次估计继续、继续后反击两组斜率。按开池者整组留出，避免同节点拆手牌造成泄漏。19 个特征包含原排序、点数、对子强度、同花、连通、轮子 A、可跟中段牌，以及假想 QQ+、AK 共 34 个响应组合的阻断数。持有 A 或 K 各挡 7 个、Q 挡 3 个，两张都指向同一组合时减一。该代理只刻画反击选择，不代替求解器的实际花色阻断或对手策略。极化时提高低同花 A、部分低同花 K 和同花连牌的相对分数，同时考虑放弃跟注的机会成本。模型未计算 EV。

岭系数从 0.0001、0.001、0.01 中取 0.001。按开池位留出时，缩放为 1.8、1.6 的两阶段模型面对开池和 3-bet 分别为 10.55、13.47，增加反击报价对继续的耦合后为 10.88、13.71，未引入额外迭代。产品将继续分数的四分之一留给原线性先验。反击以继续量为上限，显式慢打按该手继续权重计，逐手优先，0 允许纯反击。饱和区允许 0 或 100%。两个方向都用同一父容量求目标，不按步骤先到先占。单目标、原本互相兼容且无显式冲突的分配直接保留。用户改过激活参数或反击曲线时沿用原尺度。手工锁定由行动线在调用联合模型之前处理。

误差 TV 为需要改变动作归属的组合量占上游总质量 M 的百分比。对每个物理组合，以 dC、dR 表示跟注、反击的累计概率差，计算 100 × Σ(|dC| + |dR| + |dC+dR|) / (2M)。按决策等权平均，另记按 M 合并、单动作绝对误差、P90 和最大值。混合量统计两动作均超过该组合上游 1% 的父质量占比，不将正权重格数当作质量。最终误差使用实际产品分配，原型只用于选型。

## 本轮结果

每格为百分比。Solomon 表是独立实现和整源外部验证，使用了它来限制默认覆盖位置，不能再把它当成未知的最终盲测集。所有数值是特定抽象模型之间的组成差异，不给胜率或策略强度背书。

|独立来源决策|慢打下限|A13 TV → 当前 TV|P90 变化|跟注绝对误差|反击绝对误差|混合质量，旧 → 新 / 参考|
|---|---:|---:|---:|---:|---:|---:|
|面对开池|0|11.122 → 9.489|28.623 → 21.052|9.111 → 8.111|7.211 → 5.816|26.285 → 16.269 / 9.693|
|面对 3-bet|0|20.490 → 18.907|29.365 → 27.832|19.700 → 18.112|2.652 → 2.545|9.346 → 2.292 / 8.386|
|面对开池|20|11.430 → 9.865|29.168 → 21.716|9.376 → 8.457|7.561 → 6.222|27.592 → 18.029 / 9.693|
|面对 3-bet|20|20.482 → 18.831|29.365 → 27.619|19.656 → 18.002|2.680 → 2.503|11.001 → 7.129 / 8.386|

- 非盲位和前位不能仅看总体均值。未限制位置的原型面对开池平均 9.925，但 15 项中 9 项变差。限制后零慢打下 5 项改善、10 项不变，面对 3-bet 为 4 项改善、11 项不变。逐手看，面对开池平均每个节点 TT、AKo、AQo 少移动 1.652、1.358、1.250 组合，KQo、J3o 多移动 1.419、0.569 组合。20% 慢打下 CO 对 BB 面对开池仍退步 0.159 个百分点，显式约束也使几项小额反击改变。零慢打下，面对 3-bet 的混合质量偏低，不人为补混合。
- 独立表 BTN 对 BB 在原表自身目标下，面对开池 31.974 → 21.052、面对 3-bet 30.512 → 22.772。面对 4-bet 的全位置候选均值虽有改善，但该对位从 20.56 退步到约 33.19，保留旧曲线。面对 3-bet 的单节点平均另有 23.647 个全下组合，普通 4-bet 不能与之合并。
- Zimmer 表内面对开池、3-bet 的产品误差从 17.541、24.594 变为 13.726、20.826。这是开发数据，不作外部验证。HU 深度留出面对开池、3-bet 的多尺度切片上，原型为 24.10、22.53，原曲线为 31.00、31.62。九人桌聚合防守的原曲线为 10.08，拟合原型 10.28，均无依据切换。单动作开池、面对 4-bet 及 HU、九人桌不因上述系数变更。
- 原型的慢打上限裁剪有一项不满足容量。产品在源质量上求受限分配，遇到用户目标不可行则拒绝应用。两版产品三种设置各 503 行均可计算。

### 用户目标单列

BTN 2.5 → BB 10，6max 100bb，跟注 34%、极化反击 9.6%、强牌慢打下限 20%。两席均使用原始、公牌阻断前权重。BB 跟注 450.84、加注 127.296、其余 747.864 个物理组合。以下每个值依次是跟注 / 3-bet 的百分比。

|手牌|A13|联合模型|
|---|---|---|
|AA|20 / 80|20 / 80|
|AKs|20.28185 / 79.71815|20 / 80|
|KQs|46.16367 / 53.83633|0.03511 / 99.96489|
|A5s|3.83723 / 96.16277|94.23095 / 5.76905|
|72o|0 / 0|0 / 0|

KQs 不受 QQ+、AK 慢打下限约束。A5s 的阻断作用仍使其在极化时更容易反击，但同花 A 有跟注价值，不能按有阻断就自动优先加注。两份来源中单就该手也有纯跟和纯加之分。来源中 BB 跟注和反击分别为 524.568 / 213.600 和 479.430 / 209.930 个组合，且再加注额不同，因此表中 34 / 9.6 没有对应的精确答案。

## 本机复核

使用 Node 24 和项目已锁定的依赖。在空的本机临时目录 `$ref` 放置上述固定提交的 `preflop_6max.json`、`table6.bin`、`reference.rs`，以及同一 Solomon 提交的 [table.js](https://github.com/SolomonLoveOrange/poker-gto-lab/blob/6df05e9035528ebb0fd749ea368887959749f52b/src/engine/table.js)、[poker.js](https://github.com/SolomonLoveOrange/poker-gto-lab/blob/6df05e9035528ebb0fd749ea368887959749f52b/src/engine/poker.js)。放置同一 ashen 提交的 `manifest.json` 及相邻的 `preflop_169class_{20,40,60,100,150,200}bb_anteNone.json.gz`。仅在核对上游许可和内容后使用。每个文件保持原名和原始字节。脚本不联网。

```powershell
# 当前分支的根目录，$ref 使用绝对路径
$compare = Join-Path $PWD 'scripts/range-research-compare.mjs'
node --permission "--allow-fs-read=$ref" "--allow-fs-read=$PWD/scripts" "--allow-fs-write=$ref" scripts/range-research-samples.mjs $ref "$ref/range-samples.json"
# 在已有独立 331b2f4 工作树根目录，用同一绝对路径脚本生成三组 A13 结果
node --import tsx $compare $ref baseline
# 回到当前分支根目录，依次运行
node --import tsx $compare $ref fit
node --import tsx $compare $ref evaluate
node --import tsx $compare $ref product
node --import tsx $compare $ref report
```

`validation-summary.json` 为分组汇总，`validation-spots.json` 按来源、桌型、初始深度、位置、实际价格、前注、抽水和动作拆分。`validation-classes.json` 给出每手需要移动的平均组合量。阶段 0–3 分别为开池、面对开池、面对 3-bet、面对 4-bet。`polar-0`、`polar-slow`、`polar-linear` 分别代表极化 0、极化 20 和线性 0。所有中间表仅用于本机复核，不提交第三方原表或预测表。
