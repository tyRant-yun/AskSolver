# PM-011｜旧值档案的河牌选择延迟与全量报告混入导航

- **发现：** 2026-12-25，已发行 v0.3.8 的 Compact valued S3 研究只读现场 probe。
- **状态：** 实际读取延迟及超大 bank 缓存条件已观察；待分层读取、轻量发牌菜单及回归验收，未修复。
- **证据：** [正式 v0.3.8](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.3.8)、[产品查询](https://github.com/tyRant-yun/AskSolver/blob/96c39fd0dec48e4cc24e010fb399e6de8892be65/src/modules/analysis/archive-query.ts)、[归档导航](https://github.com/tyRant-yun/AskSolver/blob/96c39fd0dec48e4cc24e010fb399e6de8892be65/runtime/analysis/offline-study.ts)、[Core physical banks](https://github.com/tyRant-yun/AskSolver-Core/blob/d3d7830221c168f8500e548cf7599d80393da78f/study/physical.py)、[chance report](https://github.com/tyRant-yun/AskSolver-Core/blob/d3d7830221c168f8500e548cf7599d80393da78f/study/reports.py)、[S3 reader](https://github.com/tyRant-yun/AskSolver-Core/blob/d3d7830221c168f8500e548cf7599d80393da78f/study/stream_reader.py)。

## 症状与现场证据

公开的只是获授权实机只读 probe 的匿名汇总，不包含用户牌面、牌谱、范围、组合、档案路径或标识。观察对象是实际 8,026,974 节点、2.038 GiB、2,402 blocks 的 Compact valued S3，正式 release Product 由 cdb242a 构建、Core pin d3d7830；独立源码审计基于 Product 96c39fd，相关读取路径未因后续存储候选直接改变。没有训练、全档重验、付费模型调用或写入用户解。

| 单次或小集合观测 | 耗时 |
| --- | ---: |
| 打开归档 | 229 ms |
| 根节点读取 | 2.36 ms |
| 转牌读取 | 14.54 ms |
| 河牌 cold 读取 | 477–639 ms |
| range 读取 | 约 187 ms |
| 两个真实合法 sibling 读取 | 311 / 326 ms |

样本不是浏览器端到端 P95；没有把打开耗时、选择耗时或 range 子调用机械相加。真实 decoded single bank 为 51,506,448 B（49.12 MiB），高于当前 32 MiB decoded-block LRU 单块预算，因此该 bank 不进入其缓存；观察与重复回放路径的源码相符。chance 源码对合法物理牌完整构建 49/48 子报告并串行读取。未运行该大档的 48 张河牌全扫；以两次 sibling 的约 0.32s 粗外推约 15s 只是一项线性成本假设，不是实测菜单耗时、P95 或修复收益。

## 根因与旧约束失效（Know Why）

归档索引能随机定位，不等于只计算当前用户所需字段。旧 valued S3 的策略、值、行动 EV 读法在 physical bank 解码后一起恢复；河牌策略 slice 即可能引发全 bank 的固定策略 replay，超过 LRU 预算则再次访问重播。Core StreamStudy 的 describe 与 chance report 会请求策略及值；Product 用完整 chance report 还原合法发牌菜单/父路径，可能为尚未选择的 48/49 张牌做不必要工作。UI 实际只要合法牌与条件发牌概率时，这条合同过重。缓存本身存在，但大小与语义边界不匹配。没有证据表明每次点击都重读 2 GiB 整档，也没有实测 React 组件耗时，不能将问题归因于整个矩阵 DOM 或磁盘读取。

旧存档语义自带策略编码、残差及值确证，是必要兼容性约束；策略优先新档的 lazy reader 可避免值回放，但不自动改变旧 Full/Standard/Compact 的 reader，也不意味着 chance menu 已经 lazy。

## 修复方向与取舍（Know How，未完成）

1. 为导航新增轻量 `chance-menu` 契约：只返回经过验证的合法物理牌、条件概率和父节点 identity/路径。用真实父节点的兼容联合质量与 blocker 计数计算发牌分布，不生成任何 child strategy/value bank；独立保留用户显式请求的完整 EV/EQ chance report。条件零质量与未知概率区分，不能用均匀牌发放替代加权概率。
2. 将旧 valued 档案读取分为策略/范围/导航层与显式 EV/EQ/actionEV 值层。策略层只读取归档的正确编码与必要父策略，不调用值 replay；旧档残差语义保真，值尚未读或无法取得不是数值 0。分别缓存策略 slice、值 bank、父策略，按字节预算约束；不简单无限扩大 32 MiB、不删除块认证。
3. 其次根据测量处理重复父路径及过期请求。不要先换 UI 框架，也不要以策略-only 新默认回避旧用户存档。代价是增加值就绪状态、身份与缓存失效设计；收益需要旧档、新档同语义实测后才能量化。

## 预防与后续验收

冻结现有档或公开同规模夹具，仅执行受影响的只读路径。验证 root、turn picker、river picker、选择/快速切换/回跳、显式值请求、低到达/阻断及旧 Full/Standard/Compact、新 policy-only 的策略和值契约。轻量菜单目标 0 child bank decode、0 replay；单纯策略点击目标 0 valued replay；实际端到端 P50/P95、缓存 bypass 次数与请求队列延迟单独度量。比较同一条件分布和实际合法牌集，不把完整 chance report 的需求偷换成省略数值功能。目标与提案均未实现验收，不宣称性能已提升。参见 [PM-005 保存性能](2026-12-25-cpu-valued-save.md)、[PM-006 档案身份](2026-12-25-storage-pipeline.md)。

[索引](README.md)
