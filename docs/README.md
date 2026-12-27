# AskSolver 文档

[AskSolver 品牌迁移与兼容性](brand-migration.md)

[产品首页](../README.md) · [English](../README.en.md) · [下载正式版](https://github.com/tyRant-yun/AskSolver/releases/latest) · [AI 导航](../llms.txt)

## 我想用 AskSolver

| 要做什么 | 从这里开始 |
| --- | --- |
| 下载、校验、升级、回退 | [Windows 指南](https://tyrant-yun.github.io/AskSolver/windows/) · [Install in English](https://tyrant-yun.github.io/AskSolver/en/windows/) |
| 不安装软件，先看下注尺度如何影响跟注 | [在线互动示例](https://tyrant-yun.github.io/AskSolver/#case) · [64 秒演示](https://tyrant-yun.github.io/AskSolver/#demo) |
| 第一次输入范围并求解 | [河牌入门](https://tyrant-yun.github.io/AskSolver/quick-start/) · [可复制的范围](../site/examples/river-ranges.txt) |
| 用自己的 Agent 安装，或使用内置助手 | [安装指令](../INSTALL-AGENT.md) · [内置会话、当前画面与外部授权](research-agent.md) · [研究 Skill](../skills/asksolver-research/SKILL.md) |
| 按相同参数复现实测结果 | [BB 的 7♠7♥](examples/bb-77.md) · [多弃 10 个百分点的河牌实验](examples/river-lock.md) |
| 选设备、读 EV、保存和找回研究 | [使用手册与排错](user/README.md) |
| 了解速度、空间与精度取舍 | [性能与存档对照](https://tyrant-yun.github.io/AskSolver/performance/) · [Benchmark guide](https://tyrant-yun.github.io/AskSolver/en/performance/) |

## 我要查实现或改代码

| 任务 | 首选入口 | 对照材料 |
| --- | --- | --- |
| 在本机运行、提交修改 | [贡献指南](../CONTRIBUTING.md) | [源码运行细节](running.md) · [Git 协作](git-workflow.md) |
| 确认某项功能属于哪个版本 | [当前能力与版本](current-status.md) | [产品基线](workbench-baseline.md) · [原生组件升级](desktop-solver-upgrades.md) |
| 定位页面、后端、合同与测试 | [按任务查源码](source-map.md) | [架构](architecture.md) · [仓库职责](repository-boundaries.md) |
| 修改存档、范围或查询 | [离线研究](offline-study.md) | [Study v1 交换合同](solver-study-interchange-v1.md) · [数据来源](data-sources.md) |
| 检查数值与质量 | [验证指南](validation.md) | [Solver 合同](../contracts/solver/README.md) · [基准夹具](../benchmarks/solver/README.md) |
| 交付 Windows 版本或维护官网 | [交付门禁](product-delivery.md) · [Windows 发布](product-release-baseline.md) | [更新与回退](windows-release-updates.md) · [网站发布](site-release.md) |

## 我要找决策或历史证据

[事故复盘与工程知识](postmortems/README.md) · [开发工作入口](development-plan.md) · [任务记录分类索引](task-packs/README.md) · [设计与决策](design/solver-product-decisions-2026-12-09.md) · [旧原型恢复索引](archive/2026-12-27-retirement.md) · [历史归档](archive/README.md) · [旧版能力与限制](archive/pre-0.1.0/current-status.md) · [旧版计划](archive/pre-0.1.0/development-plan.md)

日期、平台、产品提交和引擎提交决定一份报告能说明什么。下载版功能以相应 Release 为准，源码行为以目标提交和对应测试为准。
