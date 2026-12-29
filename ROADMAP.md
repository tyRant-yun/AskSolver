# AskSolver Roadmap · 发展方向

[English](#english) · [简体中文](#简体中文) · [How to contribute / 贡献指南](CONTRIBUTING.md)

## English

AskSolver explores the intersection of numerical poker solving, AI agents and interactive learning. The roadmap is shared by [AskSolver](https://github.com/tyRant-yun/AskSolver), [AskSolver-Core](https://github.com/tyRant-yun/AskSolver-Core) and [AskSolver-Bot](https://github.com/tyRant-yun/AskSolver-Bot).

These are **development and research directions, not release promises or prescribed implementations**. See [current capabilities and version evidence](docs/current-status.md) for what is actually available, and [the architecture](docs/architecture.md) for the ownership boundaries. Research results become product features only when integrated and validated.

| Direction | Goal and why it matters | Contributions welcome |
| --- | --- | --- |
| **Agent Harness & Infrastructure** | Move toward dependable, evidence-grounded coaching and better use of local solver tools, without inventing results. | Tool contracts, context and memory, runtime and recovery, evaluations, observability, Generative UI and comparative experiments. |
| **Solver Performance** | Reduce time and memory from building a tree to reading a useful solution, without silently changing the game or precision. | CPU/GPU profiling, large-tree memory budgets, lossless policy compression, query latency, EV/EQ recovery and reproducible benchmarks. |
| **Solver Research** | Explore better ways to select actions and reach useful solutions efficiently. | Bet-size abstraction and adaptation, strategy initialization, convergence methods and neural-network-assisted solving; paper reviews, baselines, prototypes and negative results. |
| **New Features** | Make research and training more useful beyond the current workflows. | Batch studies, aggregate analysis, more general Node Lock, range modeling, practice/hand review and stronger offline opponents; concept designs and implementation proposals. |
| **Platform & Engineering** | Improve reliability, portability and maintainability for users and contributors. | Incremental Go backend migration, cross-platform/hardware support, release and update reliability, integration contracts, dependency and test design. |
| **Product & Community** | Make a rigorous solver and coach easier to learn, use and contribute to. | Interaction and information design, accessibility, localization, tutorials, website examples and independent feedback on real product paths. |

The current product already includes local CPU solving, a constrained NVIDIA GPU Beta, a research workbench, scoped Node Lock, an AI research assistant and practice entry points. The broader goals above are opportunities and may need experiments or design work before implementation; they are not claims of current support.

### Join in

- Bring ideas, papers and exploratory results to [Discussions](https://github.com/tyRant-yun/AskSolver/discussions): Ideas for proposals, General for research, Q&A for help.
- Turn an agreed, actionable problem into an issue in the owning repository. Check [good first issues](https://github.com/tyRant-yun/AskSolver/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) or [help wanted issues](https://github.com/tyRant-yun/AskSolver/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22help%20wanted%22) when available; a label is not a guarantee of open work.
- We welcome independent research, reproducible experiments, design proposals and pull requests, not just implementation of an existing plan. Read the [contribution guide](CONTRIBUTING.md) for a path matching your skills.

## 简体中文

AskSolver 探索德州扑克数值求解、AI Agent 与交互式学习的结合。这份路线图由 [AskSolver](https://github.com/tyRant-yun/AskSolver)、[AskSolver-Core](https://github.com/tyRant-yun/AskSolver-Core) 和 [AskSolver-Bot](https://github.com/tyRant-yun/AskSolver-Bot) 共同使用。

以下是**开发和研究方向，不是发布承诺，也不预先限定技术实现**。已开放功能请看[当前能力与版本证据](docs/current-status.md)，职责边界请看[架构](docs/architecture.md)。研究成果只有完成产品集成与相应验收后才是产品功能。

| 方向 | 目标与价值 | 欢迎参与 |
| --- | --- | --- |
| **Agent Harness & Infrastructure** | 让教练更可靠地依据本地 Solver 证据解释问题，而不虚构结果。 | 工具契约、上下文与记忆、运行时与恢复、评测、可观测性、Generative UI 及对照实验。 |
| **Solver Performance** | 缩短建树到可读解的时间，降低内存压力，同时不静默改变游戏或精度。 | CPU/GPU 性能剖析、大树内存预算、无损策略压缩、查询延迟、EV/EQ 恢复、可复现基准。 |
| **Solver Research** | 探索更好的行动尺度选择与高效求解方法。 | 下注尺度抽象及自适应、策略初始化、收敛算法、神经网络辅助求解；论文复现、基线、原型和失败结果。 |
| **New Features** | 扩展研究和训练工作流，让工具解决更多实际学习问题。 | 批量解算、聚合分析、更通用的 Node Lock、范围建模、练习与手牌复盘、更强离线对手；概念设计和实现提案。 |
| **Platform & Engineering** | 提高可靠性、可移植性与工程可维护性。 | Go 后端渐进迁移、跨平台与硬件适配、发布升级可靠性、集成契约、依赖与测试设计。 |
| **Product & Community** | 让严谨的求解器与教练更易于学习、使用和贡献。 | 交互和信息设计、无障碍、国际化、教程、官网示例及真实产品独立反馈。 |

现有产品已提供本机 CPU 求解、限定条件下的 NVIDIA GPU Beta、研究工作台、有作用范围限制的 Node Lock、AI 研究助手和练习入口。上述更广的发展目标仍可能需要研究或设计验证，不代表当前版本已支持。

### 如何参与

- 到 [Discussions](https://github.com/tyRant-yun/AskSolver/discussions) 交流想法、论文和探索结果：Ideas 用于提案，General 用于研究交流，Q&A 用于答疑。
- 成为范围明确、可以行动的问题后，在所属仓库创建 Issue。如果有开放任务，可以查看 [good first issue](https://github.com/tyRant-yun/AskSolver/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) 或 [help wanted](https://github.com/tyRant-yun/AskSolver/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22help%20wanted%22)；标签不保证一定有任务。
- 我们欢迎独立研究、可复现实验、设计提案与 PR，而不只是执行既定方案。根据自己的兴趣和能力，从[贡献指南](CONTRIBUTING.md)开始。
