<div align="center">
<img src="site/media/asksolver.svg" alt="" width="68">

# AskSolver

**拿一手真正困惑你的牌，问清楚它为什么这么打。**

开源的单挑翻后研究工作台。自己设范围和下注树，本机求解；在同一条行动线上核对策略、EV 和对手偏离。AI 教练可选，不是计算来源。

**<a href="https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.0/AskSolver-0.5.0-win-x64.exe">下载 Windows 11 x64 安装包</a>** · [在 GitHub 给项目 Star](https://github.com/tyRant-yun/AskSolver)

[在线体验固定解](https://tyrant-yun.github.io/AskSolver/sandbox/?case=bb77) · [看 48 秒实机短片](https://tyrant-yun.github.io/AskSolver/#film) · [English](README.en.md)

</div>

[![实机研究：在 Q♠ 8♥ 4♦ 选择 77，矩阵右侧展开六个具体组合](docs/media/v0.5/bb77-zh.png)](docs/media/v0.5/bb77-zh.png)

下载：[v0.5.0](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.5.0) · [SHA256.txt](https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.0/SHA256.txt)。上图及下列案例采自 **0.5.0 正式发布前的候选实包**；保留原始采证版本。短片另录于 0.4.0，含 0.3.8 补充资料；牌面相同不代表范围或数值相同。

## 第一次研究：77 应该下大注吗？

1. [打开 Q♠ 8♥ 4♦ 示例](https://tyrant-yun.github.io/AskSolver/sandbox/?case=bb77)。BB 对 BTN 的 3-bet 底池，底池 22.5 bb、有效后手 89 bb。只读已解节点，不登录、不用 API key，不在浏览器求解。
2. **先看范围，再点 77。** BB 整个范围小注 5.63 bb 的频率是 **40.17%**；同一节点，7♠7♥ 是 **92.42%**，7♠7♦ 是 **77.11%**。牌类相同，具体组合的策略不必相同。
3. **不要把“较少使用”读成“很亏”。** 对 7♠7♥，小注和大注 16.88 bb 在固定后续策略下的 EV 分别是 3.96685、3.96203 bb，差约 **0.00481 bb**。这是本次计算的点估计，不是每手牌的精度保证。
4. 点 **小注 → 跟注 → K♣** 再看转牌。未指定底牌的报告含 49 张合法转牌；固定两张底牌后不再是同一个分母。[查看完整输入、行动线和复现步骤](docs/examples/0.5-studies.md)

想换尺度、范围或另选牌面？安装桌面版，在空工作区新建研究。通过上面的输入重建即可；无需模型，也不假定包内附带教学解。

## 改一个对手假设，结果会变多少？

[河牌 J♠ 7♦ 2♣ 9♥ 4♠](https://tyrant-yun.github.io/AskSolver/sandbox/?case=river-lock) 上，OOP 向 20 bb 底池下注 15 bb。假设 IP 比原解多弃 **10 个百分点**。桌面 Node Lock 先预览受影响的 160 个组合，再生成独立派生解，原解可继续比较。

| 看哪个量 | 原解 | 锁定后 |
| --- | ---: | ---: |
| 以原到达权重定义的 IP 弃牌率 | 45.433% | 目标 55.433% |
| 以各自新旧到达权重观察的 IP 弃牌率 | 45.433% | 实际 53.529% |
| OOP 在河牌根节点下注 15 bb | 22.482% | 52.012% |

这是**特定范围、筹码和树下的反事实**，不是对真实对手的判断。派生解也不继承原解精度。[实机锁点预览与完成画面](docs/media/v0.5/river-lock.gif) · [重建两份解、核对停止条件](docs/examples/0.5-studies.md)

## 我能研究什么？

| 玩家要做的事 | 进入哪里 | 边界 |
| --- | --- | --- |
| 搭建我的一手牌 | Range Studio 编辑双方范围，研究页填公共牌、底池、后手和行动树 | 范围是建模输入，不是对手的真实底牌 |
| 求解并读懂下一步 | CPU 支持单挑翻牌、转牌、河牌起点；矩阵展开具体花色，沿行动线看策略、权益和 EV | NVIDIA GPU Beta 仅适用受支持的单挑、无抽水、等有效后手翻牌配置 |
| 试验对手偏离 | Node Lock 对照原解与派生解 | 河牌与[受预算约束的 CPU 翻转牌窗口](docs/examples/postflop-window-lock.md)；非全树 GPU 重训 |
| 把研究带回练习 | 对局结束后回看自己的决定，或请教练解释选中节点 | 有精确关联才给求解证据；没有数据不等于零 |

## 在 Windows 上开始

核对安装文件与同版 SHA-256；未签名的 Windows 发布者提示不同于项目的更新票据。不要关闭系统保护。DesktopV1 使用独立工作区，旧 PolicyV1 不能跨通道增量升级，不要覆盖历史研究。[安装与工作区](https://tyrant-yun.github.io/AskSolver/windows/) · [已知问题](https://tyrant-yun.github.io/AskSolver/known-issues/)

## AI 如何拿到答案？

手动研究完全在本地进行。内置教练可接 OpenAI、DeepSeek 或兼容工具调用的 API；提问及授权研究上下文可能发送到你选择的提供商。外部 Codex / Claude Code 通过[同版研究 Skill](https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.0/asksolver-research-0.5.0.zip)、CLI 或 MCP 使用同一研究服务。先授只读，核对当前局面后再授权求解或锁点。[安装 Skill](https://github.com/tyRant-yun/AskSolver/blob/v0.5.0/INSTALL-AGENT.md) · [工具与权限契约](docs/research-agent.md)

```mermaid
flowchart LR
  UI[工作台] --> R[本地研究服务]
  A[内置教练] --> R
  E[外部 Agent] --> T[Skill / CLI / MCP] --> R
  R --> Q[存档与节点证据]
  R --> J[经授权的求解或锁点] --> S[CPU / GPU Beta]
```

## 如何核查结果？

[案例记录](docs/examples/0.5-studies.md)列出计算版本、参数、训练停止条件、字节校验和可见耗时边界。翻牌案例 **395,892 节点、134,582,266 B**，不是任意树的大小；河牌原解和派生解都在隔离桌面独立重建并逐字节比对。[性能资料与适用条件](https://tyrant-yun.github.io/AskSolver/performance/) · [能力状态](docs/current-status.md)

## 源码、文档与贡献

[AskSolver](https://github.com/tyRant-yun/AskSolver) 负责产品和研究服务；[AskSolver-Core](https://github.com/tyRant-yun/AskSolver-Core) 负责数值内核、CUDA 和存档；[AskSolver-Bot](https://github.com/tyRant-yun/AskSolver-Bot) 负责练习对手与离线评估。[文档](docs/README.md) · [架构](docs/architecture.md) · [贡献指南](CONTRIBUTING.md) · [报告问题](https://github.com/tyRant-yun/AskSolver/issues/new/choose)

项目自有软件和工程文档采用 [AGPL-3.0-or-later](LICENSE)。第三方实现、数据和品牌素材沿用各自条款，见[许可范围](LICENSE-SCOPE.md)。
