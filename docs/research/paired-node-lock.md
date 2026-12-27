# 三街配对实验 node-lock/2

这是可选的本地研究能力。带版本的实验以一份完整原始策略档为参照，结果保存在研究作业里。原有河牌窗口仍能单独生成可导航的策略档。两条路径各自校验来源、预算和版本。

## 研究边界

- 需要已登记、可读、未移入回收站的 policy-lossless-1 原始档。只接受精确 raw-average-fp32，CPU 或 Resident 原始物理策略，双人、等有效后手、无抽水。未提供额外死牌入口。旧值档、量化档、派生河牌窗口、其他席位或费用模型均不在本协议内。
- 档案清单 SHA、物理策略 SHA、Game/Context、输入、树、绝对路径、行动席、顺序菜单和锁定行绑定同一次预检。路径中的非负整数是零基动作编号，牌面字符串是实际发牌。动作 bet-to、raise-to 的数字是当街宣告至的 cbb，100 cbb 等于 1 bb。跟注额以已付差额为准，弃牌退回未跟注部分。短全下沿原始合法菜单，不额外开放再加注。
- 观察根必须是有到达的翻后决策。保持根之前的原策略及双席到达权重，完整展开该根之后所有策略和公开发牌。每对相容私牌在翻牌有 45 × 44 条有序后续，转牌有 44 条。先去掉公牌、双方撞牌，再将两席权重相乘。报告节点到达相对观察根，referenceReach 相对原档根。单手 reach 是本席行权重，jointMass 计入相容对手，share 为该节点的归一化相容占比。概率或条件 EV 缺失用 null，按阻断、自己无到达和无相容对手区分原因。
- 只锁同一席，最多 8 个不同节点和 8 个附加观察点，每条路径最多 24 步。一次选择一手或多手物理组合，给出指定动作的精确频率，0 和 1 均有意义。重复节点、无效动作、同手不相容等式、原档零到达或祖先约束使该手不可能到达时拒绝。原档可达但干预后不再到达的节点仍显示约束行，条件统计留空。

## 比较口径

所有 evBb 均按已匹配池平分为零点，按 OOP、IP 两席给出。rootPotCbb 为初始池加根前双方已匹配投入。收益差按未锁一席计算，不叠加路径上各节点差值。

1. source 是原档双方继续原策略。fixed 只替换锁定行，保留原策略在剩余动作中的比例。若剩余动作的原频率全为零而仍需分配，等比分配并标记 uniformRemainder。两者的差是未调整的实际收益变化。
2. response 分别冻结原对手与干预后对手的全部策略，仅让另一席在整个窗口内求精确最佳回应。baseline 和 locked 的差表示同一席可通过最佳回应获得的收益变化。adaptationBb 是干预后从未调整到最佳回应的增益。冻结一席没有自由动作，受限遗憾为零，不代表对手在无约束下最优。
3. equilibrium 在相同完整窗口从头、分别训练无锁和受限策略。双方优化自由动作，未指定的剩余频率由求解决定。以双精度交替线性加权 CFR+ 求解，按第 32、128、512、2048 轮及上限检查，达到各自目标可独立停止。仅使用可行动作计算 restricted，另用解除约束的最佳回应计算 unlocked。半 NashConv 占根池百分比等于两席可改善收益之和除以两倍根池再乘 100。策略价值差界由两个游戏各自合法最佳回应的上下界相减。未到目标明确保留轮限和差界，区间含零时不能断言有利或有害。
4. 不使用热启动、不跨档拼接、不将策略摘要视为通用可导航解。结果不自动用于训练评分或 Bot。原 GPU 检查点缺少质量评价时保持原标记，窗口内的诊断仅覆盖本次观察根。

## 接线与复验

[独立模块合同](../../contracts/solver/paired-lock-engine.json) 将对应版本的全部模块和 Compact 清单的 SHA-256 绑定到与 Resident 相同的正式 Core 提交。[DesktopV1 构建入口](../../desktop/go/candidate/README.md) 在复制已核验的 Compact 物料后、生成清单和签名前执行下列命令。候选目录须包含 `compact/manifest.json`。脚本仅从固定 Git 对象读取模块，遇到依赖不一致或已有扩展时终止。存储合同保持不变。

    node scripts/stage-node-lock.mjs CORE_REPO FRESH_CANDIDATE_PAYLOAD

1. 有计算权限时读取 capabilities.get.lock.paired 和 node.inspect.lockReference.paired。保留 v1 的 policy 字段原意。缺研究模块时不声明 v2。所有入口共用 [请求合同](../../contracts/research-paired.ts)、[回执合同](../../contracts/research-paired-report.ts)、[研究执行器](../../runtime/research/paired-worker.ts) 和 [语义核对](../../runtime/research/paired-evidence.ts)。
2. 对照 [公开档双节点示例](../../tests/solver/paired-lock-native.ts) 先 constraint.preview，检查原组合、动作、菜单、目标、预估读器和工作内存。response 固定 1 轮，equilibrium 每侧最多 4096 轮。CPU FP64。老引擎有 1 GiB 工作区、2 GiB 总内存与 2 万节点的上限。已核验的 physical-lock-budget/1 按宿主授权划分读档与计算内存。具有 physical-window-work/1 时，先按节点数乘以（1024 加双席范围宽度之和）计展开工作量，再加（终局格与行动格之和）乘以（2 倍每侧轮数加 10 次分析）。窗口仍限 2000 万节点私牌对、2.5 亿项合计工作量，请求 128 KiB、工作进程输出 1 MiB。无有效进展预检 30 秒、计算 120 秒超时。超限明确返回 RESOURCE_LIMIT，用户自行决定是否重新选根或改预算。
3. 使用原 plan、previewId、intentId 和稳定的 requestId 调用 experiment.submit。预检有效 15 分钟，重复提交同一意图只生成一个作业。job.cancel 后等待终态。job.list 按原档找回，job.get.result 中的 jobId、referenceStudyId、plan、engineCommit 和 evidenceSha256 可复查。实验没有独立 studyId。丢失提交应答时复用原键。运行中异常退出保留 interrupted，不自动重求。
4. 配置 PAIRED_CANDIDATE 指向独立验收副本，PAIRED_TURN 指向 C13 对应的公开 1506 节点转牌档，执行下列检查。原河牌兼容门另按 [历史样本说明](../policy-window-product.md) 运行，须使用 2943 字节的冻结参考而非本机重新生成物。

    node --import tsx --test --test-concurrency=1 tests/solver/paired-lock-contract.test.ts tests/solver/paired-lock-native.ts tests/solver/research-jobs.test.ts

## 历史依据与验收边界

[全链路性能门](solver-end-to-end-performance-gate.md) 与 [存储决策](../design/solver-storage-decision-2026-12-25.md) 记录了旧 T2 宽树约 562 万节点的保存 49.191 秒、独立校验 35.134 秒、首策略 1.595 秒。GPU 传出缺项，样本和计算语义与本实验不同。沿用策略优先存储、按需值读取、现有研究权限、互斥、作业日志和可恢复发布，不改默认引擎或精度。双侧重求需要完整可验证的物理窗口，旧单河牌导出和旧 S1 多街写入均不能提供这种配对证据。这里的数值验收只针对已验证的小局，不能推断宽树性能、全局均衡或发版状态。
