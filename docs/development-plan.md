# 开发工作入口

先确定用户遇到的问题、影响的产品版本和操作路径。当前工作以已确认的任务、[开放问题](https://github.com/tyRant-yun/AskSolver/issues)和[进行中的 PR](https://github.com/tyRant-yun/AskSolver/pulls)为准。

| 工作方向 | 开始前 | 验收依据 |
| --- | --- | --- |
| 工作台与计算设置 | [当前能力](current-status.md) · [源码位置](source-map.md) | [产品基线](workbench-baseline.md)与受影响的真实操作 |
| CPU、GPU 和研究库 | [组件边界](repository-boundaries.md) · [原生升级](desktop-solver-upgrades.md) | 精确引擎版本、同一输入、可读结果和保留原研究 |
| 练习、复盘与数据来源 | [架构](architecture.md) · [数据来源](data-sources.md) | [验证指南](validation.md)和相应合同 |
| 发布与分发 | [Windows 基线](product-release-baseline.md) · [官网发布](site-release.md) | 产品与网站分别验收，指向同一正式下载 |

## 策略存档切换与后续研究

[正式版本](current-status.md)按发行标签核对。策略优先直写是[待合并候选](research/policy-only-pre-release-review.md)。[研究台账](../contracts/delivery/research-ledger.json)保留各自基线和独立成果。待验收项按实际入口补证，不能从源码存在推断用户可用。

| 顺序 | 责任与用户结果 | 下一次必要验收和停止条件 |
| --- | --- | --- |
| P0 Core → Product | 求解完成先保存策略，重开后再取当前节点数值 | 先核 Core 的 solver-correctness、evidence 和评审，再核合入树并按[升级流程](desktop-solver-upgrades.md)更新双 pin、Study 摘要、能力清单。保持旧档只读。任一身份不符即停止切换。 |
| P0 真实交付 | 从实际桌面预检到重开同一研究 | 核实最终打包的 Rust、CUDA 和读取器。公开 CPU 三街、GPU 翻牌小例覆盖目录确认、故障恢复、首策略、EV/EQ 与 AI 同源。复用冻结源。再看双语实屏、河牌派生、Practice、签名增量重构、首装退出与两次冷启动。详见[发布门禁](windows-release-updates.md)。 |
| P1 Agent | 当前手牌的解释有可核查的来源 | 用同档切换花色、席位和节点，验证过期答案失效、跨轮恢复和权限。另验获授权模型的教学质量、延迟与生成界面。脚本提供方只验证工具链。 |
| P1 Range Studio | 用户可以解释频率分母并编辑部分权重 | 线性和极化形状在同场景各达到全牌组 10% 即 132.6 加权组合，再验条件范围分母与批量编辑。启发式预设不声称 GTO。 |
| P1 Practice | 从原决策回到匹配的已求解研究 | 对齐牌面、下注历史、筹码、范围和存档身份。错源时拒绝评分。强 Bot 与练习入口分开验收。 |
| P1 NodeLock | 先证实河牌约束，再研究跨街 | 同源检查参考到达权重下的目标和重算实际频率。分组窗口与教学基线须先恢复依赖。两轮微例不能证明收敛或跨街支持。 |
| P2 Go 后端 | 保留 React 与现有服务，先比较只读查询 | 用同一公开 SQLite 夹具核对 TS 与 Go 的节点身份、空值、错误、耗时、内存和包体。缺少实测收益或兼容性证据时保留现有路径。 |
| P2 首用与增长 | 从免安装证据题走到首个自建并重开的 CPU 研究 | 经正式发行与单独批准后再部署或邀请。试点计划 8 人，分别记录网页任务与实际自建重开人数、分母、时间及求助。发现档案或数值身份事故即暂停。 |

独立保留分块恢复、轮询与诊断原型。尺度搜索保留等预算固定网格更好的负结果，批量求解暂缓。Linux CLI 和其他平台桌面分别验收。旧任务顺序见下方历史记录。

历史规划与完成记录可通过[旧计划快照](archive/pre-0.1.0/development-plan.md)和[按功能整理的任务记录](task-packs/README.md)追溯。历史目标没有自动转成新任务。
