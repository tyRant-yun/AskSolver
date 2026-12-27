# 证据覆盖与缺口

先在既有结构查，不把每个旧提交都抄成事故。当前可查事实按领域列示；未查到公开或独立证据的内容不是修复承诺。

| 仓/领域 | 现有来源与边界 | 本轮处理 |
| --- | --- | --- |
| Product — 交付与版本 | [交付门禁](../product-delivery.md)、[当前版本](../current-status.md)、[发布/回退](../windows-release-updates.md)、[工作台基线](../workbench-baseline.md) | PM-001/002/009/014，区分实现、可恢复候选、合并、公开、真机 |
| Product — 发行及网站 | [网站发布](../site-release.md)、[密封安装](../desktop-sealed-practice-gate.md)、[公告中心](../notice-center.md) | 密封缓存、运行时版本与 Sandbox 例外单列；公告信任作为独立证据门 |
| Product — 布局及策略显示 | [英文预览](../english-preview.md)、[概率显示](../design/workbench-probability-display.md)、[UI 稳定规则](../ui-layout-stability.md) | PM-003/010；花色组合矩阵尚属设计、非事故修复验收 |
| Product/Core — GameSpec、保存、预检 | [原生升级](../desktop-solver-upgrades.md)、[CPU 保存观察](../cpu-save-observability.md)、[存档决策](../design/solver-storage-decision-2026-12-25.md)、[六路径验收](../design/storage-six-path-acceptance.md)、[端到端性能](../research/solver-end-to-end-performance-gate.md) | PM-004/005/006/007/011/012/013；河牌读取已有实机只读匿名计量，轻量导航仍未实现；CPU 688s 为维护者脱敏现场统计，待公开完整原始计时；无新的宽树证明 |
| Product — Agent | [研究接口](../research-agent.md)、[独立门禁](../research/agent-harness-independent-gate.md)、[运行预算](../design/agent-runtime-budget.md) | PM-008；新增现场 partial 原因、前街证据、当前问句授权 scope 与 token 投影仍待处理；没有真实付费模型总体质量或所有提供方支持证明 |
| Core — 算法与速度/内存/精度 | [PR 决策规范](https://github.com/tyRant-yun/AskSolver-Core/blob/a121a3870497edadcb0fb5a92d520e75e0ddff5e/.github/pull_request_template.md)、[工程复盘](https://github.com/tyRant-yun/AskSolver-Core/blob/a121a3870497edadcb0fb5a92d520e75e0ddff5e/benchmarks/ENGINEERING-LESSONS.zh-CN.md)、[基线](https://github.com/tyRant-yun/AskSolver-Core/blob/a121a3870497edadcb0fb5a92d520e75e0ddff5e/benchmarks/BASELINES.md) | 保留现有实验与图；后续只有确认触发与受影响契约才加事故，局部加速不能外推 |
| Bot — 策略数据、独立验收及接入 | [AGENTS](https://github.com/tyRant-yun/AskSolver-Bot/blob/aa5f908da810a3f52d7c60ed773a7be8b246fd06/AGENTS.md)、[历史基线](https://github.com/tyRant-yun/AskSolver-Bot/blob/aa5f908da810a3f52d7c60ed773a7be8b246fd06/docs/archive/2026-11-27/BASELINE-ACCEPTANCE-2026-11-27.md)、[架构决策](https://github.com/tyRant-yun/AskSolver-Bot/blob/aa5f908da810a3f52d7c60ed773a7be8b246fd06/docs/archive/2026-11-27/evidence/v222-architect-decision.md) | 现有资料已包括历史验收与决策，本轮未独立核实新 Bot 事故，不虚构；以后回链中央索引，无需复制整个目录 |
| 历史原型与任务交接 | [旧原型恢复索引](../archive/2026-12-27-retirement.md)、[任务索引](../task-packs/README.md)、[历史归档](../archive/README.md) | 明确存档只作追溯；不把原型埋入长期事故表，待有实际回归再编号 |

## 2026-12-26 增补

本表按用户入口更新首轮清单。已有事故只追加证据或互链，按分支说明独立试验。文中短提交用于定位本地候选，公开合入和实际发行分别查 Git 与发布回执。

| 仓和入口 | 本次记录与证据边界 | 尚待核实 |
| --- | --- | --- |
| Product 恢复、安装和磁盘完整性 | [PM-013](2026-12-26-policy-recovery-symlink.md)、[PM-014](2026-12-26-candidate-evidence-identity.md)、[PM-015](2026-12-26-windows-policy-journal.md) 继续保留。集成树 [PM-016](README.md#事故索引) 单列教学档漏件、长路径和系统相对缓存。[PM-021](2026-12-26-desktop-lifecycle.md) 补关窗、回退后修复、打包和 CEF 操作。[PM-024](2026-12-26-compact-path-encoding.md) 单列输入编码。 | 长安装根、深操作后整树比对、正式签名安装、语言默认与系统交接分别取证。 |
| Product 发行与网站 | [PM-017](2026-12-26-policy-worker-and-controls.md) 分开 Core、新命令、正式包、控件与审查缺口。[PM-018](2026-12-26-withdrawal-and-channel.md) 记录 #155、#157、#158 的程序、官网和撤回时点。 | 官网撤回有线上回读，修复版仍须独立发布验收。 |
| Product / Core 策略和估值 | [PM-019](2026-12-26-ev-progress-and-equity.md) 分开真实 CPU 小档、合成宽档、双席曲线和后台拒绝。[PM-020](2026-12-26-reach-matrix.md) 核对加权到达率。[PM-025](2026-12-26-zero-equity-ratio.md) 检查河牌零权益分母。 | 用户实例的具体限制未知。Core #57 已合入，产品实包另验。EQR 需要独立胜负对照。 |
| Product 教练、范围与练习 | [PM-022](2026-12-26-coach-context.md) 补 PM-008 的切档、停止、旧值和授权证据。[PM-023](2026-12-26-range-and-practice.md) 记录顺序依赖、单位、备份和复盘。 | 区分离线回放、受控原型、实用入口和真实模型，未外发用户问题。 |
| Core、Bot 及工程试验 | [同日实测记录](2026-12-26-integration-notes.md) 归纳跨档投影、预算、调度、参考频率和固定延续与重求的区别。遗漏 Bot 启动元数据属于产品组装问题，见 PM-021。 | 未据此更换 Core、Bot 依赖或推断 Bot 强度。 |

## 仍要继续探索，而不是已经决定的方案

- 更好下注尺度的搜索、宽树压缩、跨设备后端、不同精度与后处理成本：属于 Core 实验；先冻结输入、误差和性能目标，保留失败实验/适用性，不能因低频自动改策略。
- 策略优先归档、完整值延迟与缓存：已有 [ADR](../design/solver-storage-decision-2026-12-25.md)，已决定新求解只写策略，实施与正式链路验收未完成；不能把策略-only 样本的大小或冷启动速度当成 Full/Standard/Compact 的性能。
- Node Lock 跨街、AI 读取完整花色矩阵、交互式组合视图：首先是能力/交互设计。具体错误有复现时才进入事故目录。
- CPU 并行宽度预算、阶段计时和是否减少 residual pass：PM-005 尚未证明候选收益，需同固定策略及相同存储语义对照。

[返回索引](README.md)
