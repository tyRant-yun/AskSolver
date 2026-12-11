# Riverline Poker Coach

Windows 候选构建先读[产品基线与发布验收](docs/product-release-baseline.md)。

这是 Riverline 的私有产品源码仓，负责单挑（HU）研究工作台、练习、研究与牌谱存档。不提供公开源码或安装包。

- **下载 Windows x64 离线预览：** 前往 [Riverline Releases](https://github.com/tyRant-yun/riverline-releases/releases)。支持范围、已知限制和 SHA-256 以对应发布说明为准。
- **开发此仓：** 从[运行与使用](docs/running.md)和[架构与组件边界](docs/repository-boundaries.md)开始。源码主分支、公开发布包和本地候选是不同的版本线；不要用本地候选的验收结果说明主分支或用户下载的版本。

| 仓库 | 职责 |
| --- | --- |
| poker_coach（此仓） | 私有产品源码：UI、用户旅程、业务作业、工作区及存档 |
| [riverline-solver](https://github.com/tyRant-yun/riverline-solver) | Solver 源码、算法、原生解格式、求解与查询、基准 |
| [riverline-bot](https://github.com/tyRant-yun/riverline-bot) | Bot、策略包格式与读取、翻前数据组织及评估 |
| [riverline-releases](https://github.com/tyRant-yun/riverline-releases) | 公开下载、发布说明、校验和与官网；不保存产品源码 |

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

- [文档索引](docs/README.md) · [本地运行与数据位置](docs/running.md) · [仓库职责](docs/repository-boundaries.md)
- [验证记录](docs/validation.md) · [Git 协作](docs/git-workflow.md) · [历史归档](docs/archive/README.md)

带日期的交接、原型和基准记录按当时版本阅读，不作为当前发布包的功能承诺。
