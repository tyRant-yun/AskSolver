# Riverline Poker Coach

Windows 候选构建先读[产品基线与发布验收](docs/product-release-baseline.md)。

Riverline 是独立 Solver 研究与扑克训练产品。用户已决定以现有 Solver 为基础重建 UI 和产品组织；当前完成三仓职责与策略读取整理，新工作台尚未实现，现有数据和旧解继续保留。研究与回放统一，不新增独立复盘模块。

换环境从[当前接续入口](docs/handoff-2026-12-09.md)开始，先读[三仓职责](docs/repository-boundaries.md)、[设计基线](docs/design/solver-product-foundation-2026-12-09.md)与[本轮交付](docs/task-packs/repository-organization-2026-12-09.md)。旧N01正式Bot门不阻挡独立研究；后续先核对实际计算能力，再交原型与真实研究闭环。

## 三个项目

| 仓库 | 职责 |
| --- | --- |
| [poker_coach](https://github.com/tyRant-yun/poker_coach) | 产品组织、设计、UI、功能模块、规则/业务作业、工作区和用户数据 |
| [riverline-bot](https://github.com/tyRant-yun/riverline-bot) | 策略数据/翻前表/预制库的组织和通用读取，Bot运行/适配及评估 |
| [riverline-solver](https://github.com/tyRant-yun/riverline-solver) | 算法、CPU/GPU优化、benchmark、数值核心、原生格式/查询与生成导出 |

产品按[组件锁](components.lock.json)消费精确源版本；当前Solver CPU切片`d6e762e`已接入，GPU仍为实验。大型策略制品与用户数据不进入Git。策略库独立于运行Bot，统一发行尚待实现；现版翻前候选按`config/strategy-library.json`登记安装位置。

## 启动

需要Node24、Python和Rust1.85.1；Windows还需MSVC C++构建工具。首次安装在仓库根目录执行：

```powershell
npm ci
npm run rules:setup
npm run solver:build
npm run build
npm start
```

打开[独立研究](http://127.0.0.1:5174/solver/real)；[整手练习](http://127.0.0.1:5174/play)保留为可选入口。可选HU Bot需要相邻克隆 `riverline-bot` 并执行 `npm run bot:setup -- ../riverline-bot`，来源须匹配组件锁。已有安装更新后重新构建并重启服务。安装、开发模式和数据位置见[运行与使用](docs/running.md)。

## 文档入口

- [当前状态与能力](docs/current-status.md)
- [运行与具体使用](docs/running.md)
- [架构与组件边界](docs/architecture.md)
- [当前开发计划](docs/development-plan.md)
- [数据来源与评价边界](docs/data-sources.md)
- [旧Poker Agent采用分析](docs/poker-agent-adoption.md)
- [验证证据](docs/validation.md) · [Git协作](docs/git-workflow.md)
- [全部文档](docs/README.md) · [历史开发记录](docs/archive/README.md)

历史设计、交付和失败记录已归档；其“仅规划”“Mock阶段”等描述保留当时语境。当前状态以上述入口为准。
