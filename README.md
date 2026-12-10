# Riverline Poker Coach

Riverline 是本地的双人（HU）扑克研究与虚拟筹码练习工作台。研究可以独立使用，不需要开启练习、安装可选 Bot 或配置 LLM API Key。第一版只支持 HU；六人、SNG 和旧教学演示不属于新产品入口。

- 研究：<http://127.0.0.1:5174/solver/real>
- 练习：<http://127.0.0.1:5174/play>
- 第一次使用：[运行与使用](docs/running.md)
- 开发接续：[当前状态](docs/current-status.md) · [工作区接续](docs/handoff-2026-12-09.md) · [Git 协作](docs/git-workflow.md)

## 源码启动

在产品仓库根目录运行。需要 Node.js 24、Python 及 Rust 固定工具链；Windows 源码构建还需要 MSVC 和 Windows SDK。已有发行包不走这套源码安装流程。

```powershell
npm ci
npm run rules:setup
npm run solver:build
npm run build
npm start
```

## 项目边界

| 项目 | 职责 |
| --- | --- |
| [poker_coach](https://github.com/tyRant-yun/poker_coach) | Riverline 产品、界面、业务运行和工作区 |
| [riverline-bot](https://github.com/tyRant-yun/riverline-bot) | Bot、翻前/预制策略组织与读取、评估 |
| [riverline-solver](https://github.com/tyRant-yun/riverline-solver) | 原生求解、查询、数值验证和性能研究 |

[组件锁](components.lock.json)、[三仓职责](docs/repository-boundaries.md)、[数据来源](docs/data-sources.md)及既有归属信息继续保留。个人牌谱、私有范围、解算制品和本机截图不随 Git 分发。此前教学、原型和测试证据见[历史归档](docs/archive/README.md)；不要将它们用作启动入口。
