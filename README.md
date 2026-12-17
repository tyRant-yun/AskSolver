# Riverline 历史发布档案

这里保留早期发布与实物校验值。最新版本与源码请到 [Poker Coach](https://github.com/tyRant-yun/poker_coach)。

Riverline 是一个本地 **HU NLHE（无限注德州扑克单挑）** 研究工作台。输入公共牌、双方范围和下注树，求解一个翻后局面，沿行动线查看每手牌的频率、权益和 EV。也能和基础电脑对手打虚拟筹码牌局，把结束手牌中的翻后节点送入研究。

**历史 Windows 预览下载：** [v0.1.0-preview.3 ZIP](https://github.com/tyRant-yun/riverline-releases/releases/download/v0.1.0-preview.3/Riverline-v0.1.0-preview.3-Windows-x64.zip) · [发布说明及 SHA-256](https://github.com/tyRant-yun/riverline-releases/releases/tag/v0.1.0-preview.3). Windows 11 x64 · 未签名. 解压后运行 EXE。附入门指引、两套教学范围，程序内置一份可直接打开的解库。

[新官网](https://tyrant-yun.github.io/poker_coach/) · [预览版 4 · GPU Beta](https://github.com/tyRant-yun/poker_coach/releases/tag/v0.1.0-preview.4) · [第一次解算](docs/quick-start.md) · [Windows 安装与排错](docs/windows-installation.md) · [English](README.en.md) · [报告问题](https://github.com/tyRant-yun/poker_coach/issues/new/choose)

![Riverline HU 河牌求解示例：左侧为行动树，中间为策略矩阵，右侧为选中组合的权益和行动 EV](docs/media/river-workbench-preview3.png)

## 这个仓库负责什么

- **下载和反馈**：[发布记录](https://github.com/tyRant-yun/riverline-releases/releases) · [报告问题](https://github.com/tyRant-yun/poker_coach/issues/new/choose)
- **从示例开始**：[快速上手](docs/quick-start.md) · [安装与排错](docs/windows-installation.md)
- **研究和复现**：[Riverline Solver](https://github.com/tyRant-yun/riverline-solver) 提供独立求解内核源码与实验基准。它不是这个 Windows 工作台的源码仓。
- **历史版本**：[历史 RC3 说明](archive/rc3/windows-installation.md)仅供查阅，不用于当前安装。

GitHub 自动生成的 **Source code (zip / tar.gz)** 只是这个发布仓在版本标签上的网页、文档和示例快照；不是 Windows 安装包，也不含工作台或求解器源码。

## 三分钟跑通一份研究

1. 打开 Riverline，进入「研究 → 研究模板 → 入门 · 河牌小范围」。这是原创示例，不需要翻前范围表。
2. 「行动树与计算 → 保存输入并预检 → 开始分析」。先看内存预检，再用模板选好的计算预算。
3. 点击左侧「下注至 1 bb」，看行动方从 OOP 切到 IP；最后「保存研究」。以后从「打开研究」查看，不必重算。

旧试用包没有模板？[复制双方范围并手工输入](docs/quick-start.md#1-填写局面)。截图中是示例结果，不是对新牌局的下注建议。

## 首版能做什么

| 想解决的问题 | 从哪里开始 |
| --- | --- |
| 看不同下注尺度对河牌决策的影响 | 在「行动树与计算」改 OOP / IP 下注和加注；预检输入，求解启动时再检查资源预算。 |
| 找混合策略来自哪几手牌 | 点击矩阵中的牌型，在「组合」看具体花色组合；输入权重并不等于行动频率。 |
| 比较权益和 EV | 「详情」看双方范围权益；点击行动分支后，核对当前行动方与对应的行动 EV。 |
| 把一手练习转成可重复分析的局面 | 用虚拟筹码完成整手 HU 练习，在手牌记录选择翻后行动，再点「送入研究」。 |

首版限 HU；不含多人桌分析、第三方翻前范围库或公开 GPU 版。当前包以 CPU 本地求解，不要求安装 Node、Python 或 CUDA。大型树的耗时与内存开销取决于范围、下注尺度和精度目标。

安装、保存位置和常见错误见 [Windows 使用指南](docs/windows-installation.md)。研究引擎和基准另见 [Riverline Solver](https://github.com/tyRant-yun/riverline-solver)。本仓用于发布、文档与反馈，不包含产品的私有开发记录。
