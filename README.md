# Riverline

Windows 候选构建先读[产品基线与发布验收](docs/product-release-baseline.md)。

Riverline 是用于单挑（HU）翻后研究与练习的 Windows 工作台。本仓维护产品源码、[中文官网](https://tyrant-yun.github.io/riverline/) · [English](https://tyrant-yun.github.io/riverline/en/)、[上手示例](site/quick-start.md)和[发布流程](docs/site-release.md)。

- **[Windows 11 x64 正式版 v0.1.0](https://github.com/tyRant-yun/riverline/releases/tag/v0.1.0)** · [下载、校验与回退](https://tyrant-yun.github.io/riverline/windows/) · [河牌入门](https://tyrant-yun.github.io/riverline/quick-start/)。首次安装或从预览版升级请下载完整 EXE。支持离线 CPU 求解、本地研究库及应用内更新。可选 GPU Beta 需要兼容的 NVIDIA 显卡和驱动。
- **开发此仓：** 从[运行与使用](docs/running.md)和[架构与组件边界](docs/repository-boundaries.md)开始。源码主分支、公开发布包和本地候选是不同的版本线；不要用本地候选的验收结果说明主分支或用户下载的版本。

| 仓库 | 职责 |
| --- | --- |
| riverline（此仓） | 工作台 UI、业务作业、工作区及存档、官网与发布说明 |
| [riverline-solver](https://github.com/tyRant-yun/riverline-solver) | Solver 源码、算法、原生解格式、求解与查询、基准 |
| [riverline-bot](https://github.com/tyRant-yun/riverline-bot) | Bot、策略包格式与读取、翻前数据组织及评估 |
| [riverline-releases](https://github.com/tyRant-yun/riverline-releases) | 兼容既有预览版下载、校验和及历史链接 |

产品使用[组件锁](components.lock.json)固定依赖，不随源仓更新自动切换。更换 Solver 是后端变更：保持原产品入口、工作台、业务作业和存档，分别验证预检、求解与取消、查询、保存和重开。此仓 [Solver 合同](contracts/solver/README.md)记录现有接口；这不代表通用 Solver Provider 或中立合同已接入。测试工作台不能代替原产品路径的验收。

## 开发启动

需要 Node 24、Python 和 Rust 1.85.1；Windows 还需 MSVC C++ 构建工具。在仓库根目录执行：

```powershell
npm ci
npm run rules:setup
npm run solver:build
npm run build
npm start
```

打开[研究工作台](http://127.0.0.1:5174/solver/real)或[整手练习](http://127.0.0.1:5174/play)。可选 HU Bot 须在相邻目录克隆 `riverline-bot`，再执行 `npm run bot:setup -- ../riverline-bot`；源版本需匹配组件锁。

## 文档

- [源码与验证入口](docs/source-map.md) · [文档索引](docs/README.md) · [本地运行与数据位置](docs/running.md) · [仓库职责](docs/repository-boundaries.md)
- [验证记录](docs/validation.md) · [Git 协作](docs/git-workflow.md) · [历史归档](docs/archive/README.md)

带日期的交接、原型和基准记录按当时版本阅读，不作为当前发布包的功能承诺。
