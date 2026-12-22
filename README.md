# Riverline

在 Windows 上离线研究德州扑克单挑翻后策略。设置双方范围和行动树，比较不同下注尺度下的跟注频率、组合权益与 EV，将结果保存在本地研究库。

[中文官网](https://tyrant-yun.github.io/riverline/) · [English](README.en.md) · [河牌入门](https://tyrant-yun.github.io/riverline/quick-start/) · [报告问题](https://github.com/tyRant-yun/riverline/issues/new/choose)

## Windows 下载

**[下载 v0.1.0 正式版 EXE](https://github.com/tyRant-yun/riverline/releases/download/v0.1.0/Riverline-0.1.0-win-x64.exe)** · Windows 11 x64 · 358 MB · [SHA256.txt](https://github.com/tyRant-yun/riverline/releases/download/v0.1.0/SHA256.txt) · [安装与回退](https://tyrant-yun.github.io/riverline/windows/)

首次安装或从预览版升级，先备份研究并核对 EXE 校验值。完整 EXE 未附 Windows 发布者签名。应用内更新由程序校验签名，ZIP 与 `.ticket` 由更新器使用。CPU 可独立求解，GPU Beta 需要兼容的 NVIDIA 显卡和驱动。

[正式版说明](https://github.com/tyRant-yun/riverline/releases/tag/v0.1.0) · [所有版本](https://github.com/tyRant-yun/riverline/releases) · [历史预览与校验记录](docs/site-release.md)

## 开发与发布

[本地运行](docs/running.md) · [组件边界](docs/repository-boundaries.md) · [Windows 发布验收](docs/product-release-baseline.md) · [官网发布](docs/site-release.md)

| 仓库 | 职责 |
| --- | --- |
| riverline（此仓） | Windows 产品、工作台、研究库、官网、反馈、安装包和更新附件 |
| [riverline-solver](https://github.com/tyRant-yun/riverline-solver) | Solver 源码、算法、原生解格式、求解与查询、基准 |
| [riverline-bot](https://github.com/tyRant-yun/riverline-bot) | Bot、策略包格式与读取、翻前数据组织及评估 |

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
