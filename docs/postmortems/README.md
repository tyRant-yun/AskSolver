# 工程事故复盘与知识索引

工程事故应是一份可追溯、可验证的因果记录，而非聊天摘要或第二套需求管理。这里是 AskSolver Product、Core、Bot 三仓的**跨仓事故目录**；各仓原有设计、基准、原始证据继续归各自所有者维护。

## 已有基础与本次补足

从 [文档导航](../README.md)、[版本证据](../current-status.md)、[能力台账](../capability-delivery-ledger.md)、[交付门禁](../product-delivery.md) 和 [Core 工程复盘](https://github.com/tyRant-yun/AskSolver-Core/blob/a121a3870497edadcb0fb5a92d520e75e0ddff5e/benchmarks/ENGINEERING-LESSONS.zh-CN.md) 可以找到旧决策与实测，但之前没有一个可检索的跨层事故索引。Bot 的历史接受证据同样保存在 [Bot 归档](https://github.com/tyRant-yun/AskSolver-Bot/blob/aa5f908da810a3f52d7c60ed773a7be8b246fd06/docs/archive/README.md) 中。本目录只补充事故的证据链、失效边界、修复与取舍，不迁移或删除原文。

## 事故索引

| ID / 日期 | 领域与事故 | 状态 |
| --- | --- | --- |
| PM-001 / 12-13 | [交付状态错判、旧分支修复未入主产品](2026-12-13-delivery-identity.md) | 已有交付约束；历史功能需按实际版本对账 |
| PM-002 / 12-24–25 | [运行生成 Python 缓存触发安全降级](2026-12-24-sealed-cache.md) | 修复与回归约束已合入；各次发行验收独立 |
| PM-003 / 12-25 | [英文布局与真实渲染门禁失效](2026-12-25-locale-layout.md) | 局部修复与真实验收；不能泛称全页无问题 |
| PM-004 / 12-24 | [CPU/GPU 最小下注契约分歧](2026-12-24-gamespec-minimum.md) | 最小额已统一；全下拓扑仍有区别 |
| PM-005 / 12-25 | [CPU Compact 存档等待 688 秒](2026-12-25-cpu-valued-save.md) | 已观察；优化方案待正式同源对照 |
| PM-006 / 12-25 | [GPU RLP 中转及档案来源/校验契约](2026-12-25-storage-pipeline.md) | 已合入受能力约束直写；大树与恢复仍需证据 |
| PM-007 / 12-25 | [GPU OOM 测量信息在新路径丢失](2026-12-25-gpu-admission.md) | PR #153 已合入；尚未进入 v0.3.8 标签 |
| PM-008 / 12-24–25 | [AI 上下文、节点证据与失败恢复](2026-12-25-agent-evidence.md) | 多项契约修复；现场 partial、lineage、授权 scope、token 投影仍待处理 |
| PM-009 / 12-25 | [发行运行时漂移与 Windows Sandbox WebView2 例外](2026-12-25-release-exception.md) | v0.3.8 已公开，一次性例外仍待实机补证 |
| PM-010 / 12-25 | [低到达率导致显示误导](2026-12-25-low-reach-display.md) | 已有显示层约束；求解精度与新 UI 设计仍独立 |
| PM-011 / 12-25 | [旧值档案的河牌选择延迟与发牌报告混入导航](2026-12-25-river-read-latency.md) | 实机只读观察；读取分层和轻量菜单待实现 |
| PM-012 / 12-25 | [CPU/GPU 带值档案保存的结构性延迟与退役](2026-12-25-valued-writer-retirement.md) | CPU/GPU现场计量和小型候选；已决定新策略单写，实施与真实验收待完成 |
| PM-013 / 12-25–26 | [策略恢复目标符号链接越界](2026-12-26-policy-recovery-symlink.md) | 合成OS真实反例及候选回归；正式安装文件系统独立待验 |
| PM-014 / 12-25–26 | [候选环境重置与证据身份断裂](2026-12-26-candidate-evidence-identity.md) | 工程交付失效，源码与部分证据已重建；非产品事故 |
| PM-015 / 12-26 | [Windows 策略登记提交被拒绝](2026-12-26-windows-policy-journal.md) | 两卷真实文件操作及中断恢复已验，未发行 |
| PM-016 / 12-26 | [桌面安装后教学档和按需估值失败](2026-12-26-installed-readers.md) | 候选复现，需检查实际安装路径的读取器 |

[现有证据与缺口检查](INVENTORY.md) · [新增事故最小模板](TEMPLATE.md)

## 12-26 发布与工作台复查

| ID / 日期 | 领域与事故 | 状态 |
| --- | --- | --- |
| PM-017 / 12-26 | [GPU 新算与恢复缺 Study，校验控件失去布局](2026-12-26-policy-worker-and-controls.md) | v0.3.9 撤回，候选实包已进入实卡复核 |
| PM-018 / 12-26 | [官网漏同步、发布撤回与旧工作区保护](2026-12-26-withdrawal-and-channel.md) | 撤回已执行，官网双语回读，保留签名公告和原件 |
| PM-019 / 12-26 | [CPU 档根 EV 0/49、资源误报、双席 EQ 缺行](2026-12-26-ev-progress-and-equity.md) | 原版公开输入复现，前后端与 Core 分开验证 |
| PM-020 / 12-26 | [行动线到达率只剩色块](2026-12-26-reach-matrix.md) | 实际工作台和逐组合对照，尚未发行 |
| PM-021 / 12-26 | [桌面重开、安装修复、打包与 CEF 原生交接](2026-12-26-desktop-lifecycle.md) | 候选和隔离实测，发行现场单独验 |
| PM-022 / 12-26 | [教练回流、旧数值、笔记与旧授权](2026-12-26-coach-context.md) | 区分 #155、DesktopV1 和离线实验 |
| PM-023 / 12-26 | [范围生成顺序、输入尺度和练习备份](2026-12-26-range-and-practice.md) | 总量相同仍有逐手差异，区分练习能力和研究原型 |
| PM-024 / 12-26 | [中文工作区 CPU 预检路径乱码](2026-12-26-compact-path-encoding.md) | 三组管道与冻结恢复已验，修正后实包另验 |
| PM-025 / 12-26 | [河牌零权益导致组合与类别 EQR 巨额负值](2026-12-26-zero-equity-ratio.md) | 实包查询已复现，源仓与新实包分验 |
| PM-026 / 12-27 | [安装路径误拒与 CEF 官网确认失败](2026-12-27-installed-path-and-shell.md) | 配对入口已实装修复，官网交接须按签发包独立核验 |
| PM-027 / 12-27 | [结果页助手入口扩大，配置页下一步按钮被拦截](2026-12-27-coach-launcher-hit-testing.md) | 初次 Product evidence 失败已定位；本地双路径回归通过，最终远端门待核验 |

[同日工程经验与跨仓反例](2026-12-26-integration-notes.md) 收录上传残档、恢复归属、取消与调度、跨档投影、反事实数值和测试选择。Core 和 Bot 的实现、原始实验仍归源仓维护。

## 事故、决策、实验三类记录

- **事故**：已经观察到的错误、回归、性能尾部或验证失败。写明日期、影响、真实构建/输入身份、触发、因果证据及未验证项；严重级别为团队风险判断，不以用户数、停机时长猜测。
- **决策（ADR）**：选择与放弃某实现、适用条件、权衡及改判触发条件。原文件保留在 [设计目录](../design/) 或所属源仓；本目录建立关联，不另抄一份。提案即使听起来正确也不等于修复。
- **实验**：固定输入与对照、指标单位、环境和版本、结果及反例，保留在研究/benchmark 所属位置。小样本、源级集成、实际安装、公开发行和宽树性能是不同证据。

发生重大事故后写一篇短记录即可。相关行为变更在已有 PR 模板的 Know Why / Know How 内引用对应 ID，说明复用旧约束或为什么改变；验收时仅运行其影响范围内的回归。事故文档不是新的全局发布门禁，不引入自动化模型调用，也不让脚本通过“写了报告”替代真实验收。后续发现新证据直接在对应事故追加日期与版本，不删除历史失败。固定已知公开源链接使用完整 commit；现行合同用仓内相对链接。所有可发布材料去除私人范围、牌谱、设备标识、路径、凭据、私有日志及会话。

## 参考的实际工程做法

已查阅 [Alma 的 postmortem 目录](https://github.com/yetone/alma/tree/a7b54450f43acb132a8b7310040d3aa297b41b3a/postmortem)、[索引](https://github.com/yetone/alma/blob/a7b54450f43acb132a8b7310040d3aa297b41b3a/postmortem/README.md)，代表性记录包括 [线程切换数据泄漏](https://github.com/yetone/alma/blob/a7b54450f43acb132a8b7310040d3aa297b41b3a/postmortem/003-thread-switching-data-leakage.md) 与 [Chat 流和重试问题](https://github.com/yetone/alma/blob/a7b54450f43acb132a8b7310040d3aa297b41b3a/postmortem/004-chat-streaming-retry.md)。其事故描述、影响、时间线、代码定位和预防措施值得借鉴；也可查看其 [发布前检查](https://github.com/yetone/alma/blob/a7b54450f43acb132a8b7310040d3aa297b41b3a/.github/workflows/postmortem-check.yml) 和 [发布后生成](https://github.com/yetone/alma/blob/a7b54450f43acb132a8b7310040d3aa297b41b3a/.github/workflows/postmortem-generate.yml) 工作流。前者是手动触发检查、是否失败阻断为输入选项；不能把这当作我们或其仓所有发布都必过的证明。后者由 tag 或手动触发，自动产生报告并非人工事实核证。Alma 的文件还出现重复编号，因此本仓索引使用稳定 PM ID 与日期主题文件名，避免仅凭编号或全量 fix commit 自动总结。

本目录首轮核查基线：Product `96c39fd0dec48e4cc24e010fb399e6de8892be65`、Core `a121a3870497edadcb0fb5a92d520e75e0ddff5e`、Bot `aa5f908da810a3f52d7c60ed773a7be8b246fd06`（正式 v0.3.8 标签仍是另一个已核验提交）。报告不代表这些主线在未来不再变化。
