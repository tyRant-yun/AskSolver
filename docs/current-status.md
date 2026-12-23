# 当前能力与版本

[Windows v0.2.1 发布说明](https://github.com/tyRant-yun/riverline/releases/tag/v0.2.1) · [研究使用手册](user/README.md) · [源码定位](source-map.md)

## 版本该看哪里

| 要确认的对象 | 依据 | 适用范围 |
| --- | --- | --- |
| 可公开下载的程序 | [产品 v0.2.1](https://github.com/tyRant-yun/riverline/tree/v0.2.1) · [安装文件元数据](../scripts/site/content.mjs) | 发行提交 `91dc1ba`，本次手动安装，支持后续签名增量更新 |
| AI 研究助手 | [安装与接入](../INSTALL-AGENT.md) · [研究接口](research-agent.md) · [Skill](../skills/riverline-research/SKILL.md) | 内置助手可配置模型密钥，外部 Agent 使用 CLI 或 MCP。开启视图共享后，可读取当前选择。Node Lock 支持河牌对照 |
| 桌面多尺度 CPU | [Compact 合同](../contracts/solver/compact-worker.json) · [控制面板](../src/modules/analysis/CompactTrial.tsx) | 翻牌、转牌、河牌起算。翻牌保存 S3，转河直接起算使用无损 current-1。默认快速保存，独立复核可选 |
| 桌面 GPU Beta | [Resident 合同](../contracts/solver/resident-worker.json) · [适配器](../runtime/engines/resident-adapter.ts) | 限定翻牌起点。默认保留 RLP，新建 DCFR 研究可直接保存 S3 Full |
| 源码模式与固定组件 | [组件锁](../components.lock.json) · [构建命令](../package.json) | 包括旧模板所用的引擎快照和 Bot，不代表桌面所有原生组件 |
| 官网演示 | [案例来源与参数](../site/media/case.json) | 画面取自 `7007e10`，用于教学，不能用来确认当前版本按钮或菜单 |

v0.2.1 的 GPU 使用 [Solver 8f44632](https://github.com/tyRant-yun/riverline-solver/tree/8f44632dae53421863331472e1a8fb7697e058ce)，Compact CPU 使用 [Solver 14b0a07](https://github.com/tyRant-yun/riverline-solver/tree/14b0a077a1b9953f136cec64f55406d3587db846)。要判断某次构建实际用到的版本，按[升级说明](desktop-solver-upgrades.md)核对合同、构建记录和运行回执。

## 支持范围

- 单挑翻后研究支持设置范围与行动树、资源预检、查看频率和期望值、重开本地研究。六人桌翻前位置可用于选择两方进入研究。
- 计算资源与精度依赖局面。训练误差、存档复核和网页示例分别记录。[性能数据与条件](https://tyrant-yun.github.io/riverline/performance/)
- 练习对手与求解器职责分离。实战频率、独立求解的局部 EV 和训练评分各有前提。[数据来源](data-sources.md) · [职责边界](repository-boundaries.md)

早期实现、原型及已知限制见[历史状态快照](archive/pre-0.1.0/current-status.md)。旧记录仅说明当时的构建。
