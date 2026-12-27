<div align="center">
<img src="site/media/asksolver.svg" alt="AskSolver" width="72">

# AskSolver

**Ask. Solve. Understand.**

以本地 Solver 为计算基础、以 AI 为研究入口的德州扑克工作台。按自己的范围与行动树求解，读懂每手牌的策略，并把对手偏差变成可复查的实验。

> **[v0.4.0 · Windows 11 x64](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.4.0)** · 2026-12-27 UTC · [独立安装包](https://github.com/tyRant-yun/AskSolver/releases/download/v0.4.0/AskSolver-0.4.0-win-x64.exe) · [研究 Skill](https://github.com/tyRant-yun/AskSolver/releases/download/v0.4.0/asksolver-research-0.4.0.zip) · [SHA256.txt](https://github.com/tyRant-yun/AskSolver/releases/download/v0.4.0/SHA256.txt)

[安装与工作区](#windows-工作区) · [官网](https://tyrant-yun.github.io/AskSolver/) · [第一次求解](https://tyrant-yun.github.io/AskSolver/quick-start/) · [接入 AI](#接入-ai) · [English](README.en.md)

Windows 11 x64 · CPU 本地求解 · NVIDIA GPU Beta · 仅供离桌研究与练习

</div>

[![AskSolver 当前真实工作台：策略矩阵、组合和本机证据](site/media/workbench.webp)](site/media/workbench.webp)

*真实教学存档、证据回放示意。[核查本地回执](site/media/workbench-evidence.json)。非实时模型回答；截图与正式发行包分别记录。*

## 你可以用它做什么？

| 研究问题 | AskSolver 的能力 |
| :--- | :--- |
| 我想研究自己的范围和尺度 | 在 Range Studio 编辑双方范围，按百分比或 0–1 权重导入。建树时区分加注到 2.5 倍和跟注后底池百分比 |
| 这手牌为什么过牌或下注？ | 策略矩阵、实体组合、行动频率、权益与 EV、阻挡效应、策略分组 |
| 换一张公共牌或行动，会怎样？ | 行动线、发牌分支和公共牌报告；按实际存档覆盖进行查询 |
| 对手有偏差，如何调整？ | 从精确策略档选择翻牌、转牌或河牌节点，指定对手哪些组合少诈唬，再对比调整前后的最佳回应 |
| 刚才那手练习牌打得如何？ | 完局后选中自己的决定，核对所关联研究的策略与可用的行动 EV，再交给教练复盘 |
| 能不能让 Agent 帮我研究？ | 内置 API 模型或外部 Skill、CLI / MCP，共用本地研究服务与权限 |

**研究不是让 AI 猜一个 GTO 答案。** 我们希望用户能够提出问题、从真实 Solver 结果获得证据，再决定是否需要改变条件重新求解。数值由具体档案、节点、组合和单位限定；AI 解读可能出错，仍需核对计算结果。

## 两个实际研究问题

### 01 · 全范围和单手会有不同的策略

上图为独立河牌锁定派生档：9♣ 6♠ 2♦ A♣ 3♥，底池 22.5 bb。选中 OOP 的 7♥7♠ 后：

| 行动 | OOP 全范围 | 7♥7♠ | 本手行动 EV |
| :--- | ---: | ---: | ---: |
| 下注 16.88 bb | 40.2% | 1.9% | 8.504 bb |
| 过牌 | 59.8% | **98.1%** | 11.038 bb |

固定该解的后续策略，两个行动的 EV 差为 **2.534137 bb**。数据来自真实本机回执，范围权重、策略混频和行动 EV 不能混成同一个概念。

另一个完整可复现的 [BB77 翻牌案例](docs/examples/bb-77.md) 中，两档下注频率差异明显，但 EV 只差约 0.0037 bb。这个对照说明为什么不能只看策略矩阵的颜色判断决策代价。

### 02 · 对手多弃牌 10 个百分点后，我该如何调整？

独立教学案例：J♠ 7♦ 2♣ 9♥ 4♠，底池 20 bb，有效后手 80 bb。将 IP 面对 75% 底池下注的弃牌率按原到达权重调高 10 个百分点，从 OOP 首注之前重算。

| 指标 | 原解 | 派生解 |
| :--- | ---: | ---: |
| OOP 首注频率 | 22.482% | **52.012%** |
| OOP 起点范围 EV | 9.1804 bb | **9.6363 bb** |
| IP 弃牌率（按原到达权重） | 45.433% | 55.433% |
| IP 弃牌率（按各自到达权重） | 45.433% | 53.529% |

为什么目标多弃 10 个百分点，实际只多弃 8.096 个百分点？重算改变了行动组合与阻断关系，因此新到达权重下的弃牌率也变了。[完整实验、输入与局限](docs/examples/river-lock.md)

这里的 Node Lock 是河牌局部实验，窗口之前的到达范围固定，不代表从翻牌重新求得完整 GTO 均衡。

**延伸阅读：** [读懂第一次河牌查询](https://tyrant-yun.github.io/AskSolver/study-first-query/) · [频率与行动 EV](https://tyrant-yun.github.io/AskSolver/study-bb77/) · [Node Lock 与到达权重](https://tyrant-yun.github.io/AskSolver/study-river-lock/) · [GPU 基准的计时口径](https://tyrant-yun.github.io/AskSolver/study-gpu-benchmark/)

## Windows 工作区

**[v0.4.0 · Windows 11 x64](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.4.0)** · 2026-12-27 UTC

Windows 11 x64 使用一个独立 EXE，内含 CEF，无需另装 WebView2、浏览器或 CPython。

[独立安装包](https://github.com/tyRant-yun/AskSolver/releases/download/v0.4.0/AskSolver-0.4.0-win-x64.exe) · [研究 Skill](https://github.com/tyRant-yun/AskSolver/releases/download/v0.4.0/asksolver-research-0.4.0.zip) · [SHA256.txt](https://github.com/tyRant-yun/AskSolver/releases/download/v0.4.0/SHA256.txt)

使用前，在下载目录用 PowerShell 计算所选文件的 SHA-256，与本版清单的同名条目比对。Skill 仅供需要 Agent 接入的用户选装。

```powershell
Get-FileHash -Algorithm SHA256 .\AskSolver-0.4.0-win-x64.exe
Get-FileHash -Algorithm SHA256 .\asksolver-research-0.4.0.zip
```

EXE 未附 Windows 发布者签名。两份票据分别用于校验安装包和更新包。请保留系统防护，来源存疑或哈希不符时停止安装。

请手动下载 EXE。旧版不会自动升级到 DesktopV1，跨通道不提供增量更新。保留旧安装目录、PolicyV1 和研究文件，数据不会自动迁移。

运行校验过的安装包。以后从下方路径打开工作台，研究保存在同目录的 data 文件夹。

`%LOCALAPPDATA%\AskSolver\DesktopV1\AskSolver.exe`

[安装与校验](https://tyrant-yun.github.io/AskSolver/windows/) · [让 Agent 安装](https://github.com/tyRant-yun/AskSolver/blob/v0.4.0/INSTALL-AGENT.md)

> 请按 https://github.com/tyRant-yun/AskSolver/blob/v0.4.0/INSTALL-AGENT.md 在这台 Windows 电脑安装并启动 AskSolver 和当前 Agent 的研究技能，校验文件，等我亲自开启只读权限后检查连接。

**[v0.3.9 已撤回](https://tyrant-yun.github.io/AskSolver/known-issues/)**  v0.3.9 使用统一策略存档时，GPU 求解可能在测量显存前就失败。仅凭这个错误无法判断显存是否不足，也不能认定所有存档都已损坏。 请保留原安装目录、研究文件和工作区。不要删除、迁移或用旧版本覆盖 PolicyV1。

## 接入 AI

- **内置助手：** 点击研究助手，在「模型设置」配置 OpenAI、DeepSeek 或支持工具调用的兼容 API。可以读取当前研究、提出方案、规划计算，使用临时或持久会话。
- **外部 Agent：** Codex、Claude Code 等具备本机命令或 MCP 的 Agent，通过同一套研究服务访问解库；先开启只读授权，再按需要共享当前节点和组合。计算、锁定与作业操作需相应权限。

[源码 CLI / MCP 合同](docs/research-agent.md)

模型服务商可能收到研究数据、问题与会话上下文，临时会话不写入本机历史，但仍会向指定模型发送信息。手动研究与本地求解不依赖模型 API。模型不能提供未建行动的精确 EV，也不应将缺失数据按 0 解释。

## 支持边界与版本身份

| 组件 | 当前可用范围 |
| :--- | :--- |
| CPU | 两人翻后，可从翻牌、转牌或河牌起算；存档模式和资源要求见计算面板 |
| GPU Beta | 兼容 NVIDIA CUDA/NVML 的受支持翻牌起点，双人、无抽水、等有效后手；默认 FP32，资源不足时停止 |
| Node Lock | 河牌及符合条件的[有预算限制的翻牌/转牌 CPU 窗口](docs/examples/postflop-window-lock.md)：参考策略与后续街必须完整可核验，不是 GPU 整树重训。 |
| 研究档案 | 策略和报告取决于已求解节点、编码、到达范围与存储模式；未覆盖数据不补零 |
| 分发状态 | [v0.4.0](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.4.0) 使用独立 DesktopV1 工作区。请另外核对实际运行版本。 |

**版本不要混用。** 公共发行、内核固定版本、主线源码和本机运行的 worker 是独立身份。[当前能力与版本证据](docs/current-status.md) · [CPU/GPU 性能及存档实测](https://tyrant-yun.github.io/AskSolver/performance/)

## 工程架构与参与开发

本仓是产品与研究服务；数值内核和训练对手各自独立。

```mermaid
flowchart LR
  A[桌面工作台] --> R[研究服务]
  B[内置 AI] --> R
  C[外部 Agent] --> D[CLI / MCP] --> R
  R --> L[研究档案 / 策略查询]
  R --> J[求解与受控实验作业]
  J --> S[CPU Solver]
  J --> G[GPU Solver Beta]
```

| 仓库 | 职责 |
| :--- | :--- |
| [AskSolver](https://github.com/tyRant-yun/AskSolver) | 产品、研究 API、AI 界面和发行 |
| [AskSolver-Core](https://github.com/tyRant-yun/AskSolver-Core) | 求解算法、CUDA、存档格式与可复现基准 |
| [AskSolver-Bot](https://github.com/tyRant-yun/AskSolver-Bot) | 练习对手、策略包及离线评测 |

[开发启动](CONTRIBUTING.md) · [文档索引](docs/README.md) · [架构](docs/architecture.md) · [源码地图](docs/source-map.md) · [数据来源](docs/data-sources.md) · [AI 导航](llms.txt) · [报告问题](https://github.com/tyRant-yun/AskSolver/issues/new/choose)

## 开源许可

自研程序与原创工程文档采用 [AGPL-3.0-or-later](LICENSE)。第三方代码、数据、范围与品牌素材仍按各自许可处理，详见[许可范围与来源](LICENSE-SCOPE.md)。
