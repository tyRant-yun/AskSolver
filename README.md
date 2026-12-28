<div align="center">
<img src="site/media/asksolver.svg" alt="AskSolver" width="72">

# AskSolver

**让 AI 读懂你的解，而不是凭感觉告诉你该怎么打。**

开源的单挑翻后 Solver + AI 教练。自己定义范围与行动树，在本机求解、复盘，让每个解释回到策略证据。

**[下载 Windows 11 x64 安装包](https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.2/AskSolver-0.5.2-win-x64.exe)**

[在线体验固定解](https://tyrant-yun.github.io/AskSolver/sandbox/?case=bb77) · [官网](https://tyrant-yun.github.io/AskSolver/) · [给项目 Star](https://github.com/tyRant-yun/AskSolver) · [English](README.en.md)

[正式发行 v0.5.2](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.5.2) · [SHA256.txt](https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.2/SHA256.txt) · [AGPL-3.0-or-later](LICENSE)

</div>

[![实机研究：Q♠ 8♥ 4♦ 选择 77，策略矩阵旁展开六种具体组合](docs/media/v0.5/bb77-zh.png)](docs/media/v0.5/bb77-zh.png)

*公开实机采证：0.5.0 正式版发布前的同系列候选包；不是合成效果图。* [案例与原始输入](docs/examples/0.5-studies.md) · [48 秒实机短片](https://tyrant-yun.github.io/AskSolver/#film)（短片另录于 0.4.0，含 0.3.8 补充资料）。

## 为什么做 AskSolver？

Solver 给出了下注频率和 EV，但学习者真正想问的往往是另一件事：

- **为什么这手牌混合下注？** 大注频率很低，是因为大注真的亏，还是两个尺度几乎无差别？
- **为什么同一手牌换个花色，策略就不一样？** 这个节点的范围来自之前哪些行动？
- **如果我认为对手跟注太多、诈唬太少，原策略是否仍然合适？** 能不能调整假设、重新求解，然后比较结果？

AskSolver 连接这些问题与可检查的本机求解结果。它并不需要通过 AI 才能工作：Solver 提供计算，AI 教练负责查询、组织解释和协助实验；你可以随时回到原始策略、自行验证结论。

产品用于**离桌学习、复盘与研究**，不是实战实时辅助工具。浏览器固定解体验无需安装、登录或 API key，但不提供任意局面的在线求解。

## 快速开始

### 不安装：体验一手牌
[打开 77 固定解](https://tyrant-yun.github.io/AskSolver/sandbox/?case=bb77)，进入 Q♠ 8♥ 4♦ 的 3-bet 底池。选择手牌、切换具体花色，再沿行动线走到转牌；右侧说明与这些公开的预计算节点绑定。这个入口让你先了解 AskSolver 怎样读解，不假装正在运行 Solver 或实时模型。

### 在 Windows 上研究自己的牌

1. 从上方下载正式安装包，下载目录中用 PowerShell 校验对应的发布清单：

   ```powershell
   Get-FileHash -Algorithm SHA256 .\AskSolver-0.5.2-win-x64.exe
   ```

   比对 [SHA256.txt](https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.2/SHA256.txt) 中完整文件名和摘要，确认无误后执行。EXE 没有 Windows 发布者签名；项目的更新票据是另一层校验，不要关闭系统安全保护。
2. 打开桌面研究工作台，新建局面。输入公共牌、底池、有效后手和位置；从 Range Studio 编辑或导入双方范围。
3. 设置每街允许的下注及加注尺度，确认求解资源预检。选择 CPU 或符合条件的 NVIDIA GPU Beta；同一棵树的求解与存档使用相同输入语义。
4. 求解、保存并打开研究。先查看策略矩阵和行动线，再查看某个组合的 EV / EQ、对手范围、以及不同公共牌上的分支。
5. 如需教学，在当前研究节点打开内置 AI 助手，配置自己的模型 API。也可使用 Codex / Claude Code 从本机接入研究接口。手动 Solver 功能无需模型。

[完整快速上手指南](https://tyrant-yun.github.io/AskSolver/quick-start/) · [安装、工作区及回退](https://tyrant-yun.github.io/AskSolver/windows/) · [已知问题](https://tyrant-yun.github.io/AskSolver/known-issues/)。DesktopV1 使用独立工作区；保留更早 PolicyV1 的安装与研究，不自动跨通道迁移。

## 核心能力

### 1. Range Studio：从假设出发建立范围

- 用双方 13×13 矩阵编辑范围权重，导入文本范围；按线性、极化方式建立可调的范围，并按行动场景组织进攻及防守假设。
- 通过调整百分位和权重表达一个范围内的不同参与频率，而不仅是满频纳入或完全删除。
- 在工作台核对位置、底池、后手和范围是否相容，然后再提交 Solver。

范围是你的建模输入，不是对真实对手隐藏底牌的判断，也不是任何位置和筹码深度的唯一 GTO 翻前策略。[Range Studio 工作流与假设](docs/design/range-studio-workflow.md)

### 2. Local Solver：CPU 与 NVIDIA GPU Beta

| | CPU | GPU Beta |
| --- | --- | --- |
| 起始街 | 单挑翻牌、转牌、河牌 | 受支持的单挑翻牌 |
| 行动树 | 用户设置下注与加注菜单 | 受支持的菜单和资源约束 |
| 求解位置 | 本机 CPU | 本机 NVIDIA GPU |
| 策略档 | 新建采用统一策略存档 | 新建采用统一策略存档 |

GPU Beta 当前适用于受支持的无抽水、等有效后手翻牌局面。资源预算和计算质量仍取决于输入、树、设备和实际求解；超出能力时应明确拒绝而不是暗中裁掉动作。多玩家桌的翻前背景与双人翻后求解是不同问题，当前不是多人翻后 Solver。

### 3. Research Workbench：从范围看到具体组合

- 研究 13×13 策略、下注频率、组合权重、行动线到达率、不同花色和阻断效应。
- 比较动作 EV、权益 EQ、策略分组和对手范围；沿真实的行动/发牌分支继续研究。
- 先读取已保存策略，在所选节点按需计算 EV 与 EQ。未取得的数值、结构性不可达和真实零值不能混为一谈。
- 可按原研究打开和复查；研究就绪不意味着每个节点都精确到相同程度。

这些不是彼此孤立的图表：你可以从全范围的下注比例下钻到单个组合，再追溯它为什么进入当前行动线。

### 4. Node Lock：把对手偏离变成可核查的实验

不只是修改一行频率的展示。选择原研究节点，说明准备约束哪类手牌及动作，先预览影响，再求解符合契约的派生场景；把新旧策略和原假设并排比较。

支持可重建的河牌场景和[受预算约束的 CPU 翻牌/转牌窗口](docs/examples/postflop-window-lock.md)。这不是任意街完整 GPU 树的再训练，也不会自动验证你对某个真实对手的判断。

### 5. AI 教练：问为什么，回到证据

[![Solver 原始节点证据与 AI 研究界面在同一工作台中显示](site/media/workbench.webp)](site/media/workbench.webp)

*较早版本公开教学存档的实际工作台画面：历史证据只读回放，非实时模型回答。* [原始截图证据](site/media/workbench-evidence.json)。这手河牌与首屏的翻牌案例不是同一个研究。

内置助手读取用户已选择或授权的研究与节点，沿真实路径查询策略、范围、EV / EQ、阻断关系和更早街的行动信息。它既可以回答问题，也可以协助构造研究：

| 你想做什么 | 助手的研究方式 |
| --- | --- |
| 解释现在为什么这样打 | 使用节点、组合、范围和行动线工具，比较固定策略下的动作 EV |
| 了解一种德州理论 | 按意图查找本地结构化理论卡；理论解释与这个局面的实测证据分开 |
| 设置并计算新局面 | 根据你提供的情景、牌面与范围预览 GameSpec 和菜单，经确认提交受支持的 CPU 求解 |
| 研究对手偏离 | 在符合契约的节点预览 Node Lock 约束，确认后生成独立派生实验 |
| 回看结论 | 用结果来源指向研究、组合或行动线，并通过产品界面查看对应证据；不能定位时明确说明 |

你可以追问：

- 这两种下注的 EV 差了多少？是否值得维持混合策略？
- 对手的哪些牌可能走到这个节点？哪些组合因为更早的行动不再出现？
- 如果改变范围或约束一个动作，能否构造并计算一个反事实？

模型可以帮助提出和解释研究，但必须标明输入假设、缺失证据和 Solver 的适用范围；只读、计算与策略约束是不同权限。内置教练可配置 OpenAI、DeepSeek 或兼容工具调用的 API。模型响应依赖提供商与输入，以上图不是付费模型效果评测。

### 6. Practice：把研究带回自己的决策

通过单挑练习、指定局面及范围进行对战训练，结束后回看自己的行动。可关联对应的研究证据进行复盘，不因 Bot 给了不同建议就把动作判为 GTO 错误。

练习对手和自主求解引擎职责独立，有真实关联才提供相应的求解证据。产品采用三套外观和统一工作布局，中英文界面可切换。[当前功能和受限能力](docs/current-status.md)

## How it works · 它是如何工作的？

```mermaid
flowchart TD
  U["研究者 / 对局复盘"] --> W["React / TypeScript 工作台"]
  W --> R["共享本地研究服务"]
  A["内置 AI 教练"] --> R
  E["Codex / Claude Code"] --> T["Skill / CLI / MCP"]
  T --> R
  R --> G["GameSpec · 范围 · 行动树"]
  G --> S["Rust CPU / CUDA GPU"]
  S --> P["完整策略存档"]
  P --> Q["节点查询 · EV / EQ · 行动线"]
  Q --> R
```

**同一套局面和证据，多个使用入口。** 桌面界面、内置 Agent 和外部 Agent 使用本地研究服务，而不是为 AI 复制一套 Solver 计算逻辑。Go/CEF 负责独立桌面分发和窗口，React / TypeScript 提供工作台，Rust CPU / CUDA 内核负责数值求解。

**保存策略，而不是强制保存每个节点的所有估值。** 新生产路径保存完整策略，打开后按所选节点读取或计算 EV / EQ；独立的质量审计与过去的有值存档格式并未因此混作新的默认写入路径。这样把求解、持续性、存储和查询各自的证据分开，保证缺失值不会伪装成零。[架构](docs/architecture.md) · [策略档决策](docs/design/policy-publication-lifecycle.md) · [研究接口](docs/research-agent.md)

## 两个真实研究案例

### 案例 A：77 应不应该下大注？

[查看交互式固定解](https://tyrant-yun.github.io/AskSolver/sandbox/?case=bb77)。BB 对 BTN 的 3-bet 底池，翻牌 Q♠ 8♥ 4♦，底池 22.5 bb、有效后手 89 bb。

| 指标 | 这个研究的结果 |
| --- | ---: |
| BB 整个范围小注 5.63 bb | 40.17% |
| 7♠7♥ 小注频率 | 92.42% |
| 7♠7♦ 小注频率 | 77.11% |
| 7♠7♥ 小注 EV | 3.96685 bb |
| 7♠7♥ 大注 16.88 bb EV | 3.96203 bb |

同为 77，阻断关系和范围权重可能不同；两下注 EV 差约 **0.00481 bb**，较少选用大注不等于大注一定是严重错误。这是同一解的固定策略点估计，不是该求解精度的普遍承诺。

继续点 **小注 → 跟注 → K♣**。未指定底牌的报告含 49 张合法转牌；固定两张底牌后，分母已经不同。 [实际输入、复现流程与停止条件](docs/examples/0.5-studies.md)

### 案例 B：如果对手多弃牌 10 个百分点？

[打开河牌固定解](https://tyrant-yun.github.io/AskSolver/sandbox/?case=river-lock)。J♠ 7♦ 2♣ 9♥ 4♠ 上，OOP 向 20 bb 底池下注 15 bb。假设 IP 比原解多弃 **10 个百分点**，桌面 Node Lock 预览受影响的 160 个组合并生成派生解。

[![实际 Node Lock 预览、派生研究及结果](docs/media/v0.5/river-lock.gif)](docs/media/v0.5/river-lock.gif)

| 看哪个量 | 原解 | 锁定后 |
| --- | ---: | ---: |
| 以原到达权重定义的 IP 弃牌率 | 45.433% | 目标 55.433% |
| 以各自新旧到达权重观察的 IP 弃牌率 | 45.433% | 实际 53.529% |
| OOP 在河牌根节点下注 15 bb | 22.482% | 52.012% |

原权重下的目标与新策略下的实际频率是两个不同的问题。反事实只对所给范围、筹码和行动树成立；派生解不能继承原解的精度。 [复现实验并核对新旧范围](docs/examples/0.5-studies.md)

## Performance & Benchmarks · 数字可以核对，而不是只看宣传

我们区分真实求解、策略写入、启动、首节点可见和全量价值计算。不同硬件、树、范围、误差目标和计时边界不可直接比较。

| 已公开证据 | 结果及边界 |
| --- | --- |
| [77 案例](docs/examples/0.5-studies.md) | 0.5.0 候选真实小树：395,892 节点，134,582,266 B 存档 |
| [Node Lock 案例](docs/examples/0.5-studies.md) | 同一候选中河牌基准档与派生档重新生成，分别逐字节验证 |
| [Windows 候选真实启动](docs/examples/0.5-studies.md) | 首开 6.146 s、重开 1.617 s；各一次观测，并非硬件受控分布 |
| [历史 CUDA W4 对照](https://tyrant-yun.github.io/AskSolver/study-gpu-benchmark/) | 固定输入与同树目标，两个开发牌面上平均 121.36 → 106.09 s、75.74 → 66.39 s；非当前正式版的速度保证 |

历史 W4 实验使用 synthetic ranges、0.1% 根底池半 NashConv 目标和 CPU FP64 独立核对，并等待新进程读取 100 个根节点策略行。它展示的是可复核的实验方法，不代表任意宽树能装进显存。公开数据及条件见 [性能研究](https://tyrant-yun.github.io/AskSolver/performance/) 与 [W4 固定提交的实验协议及复现命令](https://github.com/tyRant-yun/AskSolver-Core/blob/0da8eb11242232ed79079d72a76e907e81355245/benchmarks/tts/w4/README.md)。按协议在历史检出中离线执行 `verify.py` 和 `analyze.py` 可核对[公开测量数据](https://github.com/tyRant-yun/AskSolver-Core/blob/0da8eb11242232ed79079d72a76e907e81355245/benchmarks/tts/w4/results/measurements.json)，无需重新训练。[归档索引](https://github.com/tyRant-yun/AskSolver-Core/blob/0870f3256752e163b70c84626eb9506b5cdc9c17/docs/research/archive-0da8eb11.md)记录当前主线迁出实验脚本的原因和恢复步骤。

两份示例的公开参数和投影可用 `node docs/examples/check-0.5-studies.mjs` 离线检查（无需重跑 Solver 或模型）。不要把数值检查、文件 SHA-256 和独立收敛质量审计视为同一个证明。

## Agent Integration · 让你已有的 Agent 调用真实 Solver

| 使用方式 | 如何开始 |
| --- | --- |
| 内置 AI | 桌面研究中打开助手、选择模型、提供你的 API key；手动求解始终可离线使用 |
| Codex / Claude Code | 下载与产品同版的 [AskSolver Research Skill](https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.2/asksolver-research-0.5.2.zip)，按 [安装说明](https://github.com/tyRant-yun/AskSolver/blob/v0.5.2/INSTALL-AGENT.md) 接入 |
| 工程集成 | 通过本机 CLI 或 MCP 使用共享研究服务，先授只读，检查真实当前研究与节点，再按需允许计算和约束 |

接入后可以从你的真实局面开始对话，例如：

> 读取我当前选中的节点。先解释双方的范围和动作频率，再比较这手牌的小注和大注 EV。如果两个动作几乎无差别，说明我应该如何理解这个混合策略；不要擅自调整我的范围或启动新计算。

Agent 应根据用户的问题选择查看证据、比较范围、预览新研究或请求对手约束，而不是直接假设牌面或制造没有计算过的数据。提问以及你授权的研究上下文可能发往你所用的模型服务商；本地存档与手动求解不依赖模型 API。 [工具列表、权限及证据契约](docs/research-agent.md) · [Skill 源码](skills/asksolver-research/SKILL.md)

## Repositories & Documentation

| 仓库 | 负责什么 |
| --- | --- |
| [AskSolver](https://github.com/tyRant-yun/AskSolver) | 桌面工作台、范围及局面管理、研究服务、AI Harness、练习、分发 |
| [AskSolver-Core](https://github.com/tyRant-yun/AskSolver-Core) | Rust / CUDA 求解、策略档与数值读取、正确性 oracle 和可复现研究 |
| [AskSolver-Bot](https://github.com/tyRant-yun/AskSolver-Bot) | 练习对手、策略资源、离线评价；不是数值 Solver 的替代 |

从 [文档索引](docs/README.md) 查找使用、架构和研究资料；从 [源码地图](docs/source-map.md) 找当前实现。 [发行能力与版本证据](docs/current-status.md) 区分正式功能、Beta、实验和计划。

## Contributing · 一起改进开源 Solver

欢迎提供有复现价值的问题、可检验的范围/树研究，以及数值、性能、交互与 AI 工具链的改进方案。我们更看重可复现的证据和明确的适用范围，而非仅宣称“更快”或“更准确”。

- [报告问题](https://github.com/tyRant-yun/AskSolver/issues/new/choose)：附产品版本、设备、起始街、输入范围/尺度及脱敏复现步骤，不要上传私人牌谱或 API key。
- [贡献指南](CONTRIBUTING.md)、[按影响范围安排测试](docs/test-impact-plan.md) 和 [工程事故与取舍](docs/postmortems/README.md)：了解改动为何发生及如何验证。
- [AGENTS.md](AGENTS.md)：工程约束与 Agent 协作要求；[许可范围](LICENSE-SCOPE.md)：项目自有软件与工程文档采用 AGPL-3.0-or-later，第三方代码、数据和品牌素材沿用各自许可。

如果 AskSolver 对你的研究有帮助，欢迎 [Star 仓库](https://github.com/tyRant-yun/AskSolver) 并分享可复核的使用体验。
