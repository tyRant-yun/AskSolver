# Riverline · 德州扑克翻后求解器

**在 Windows 上离线复盘单挑底池，研究 GTO 策略。** 输入双方范围和下注尺度，比较每个动作的期望值（EV），再沿行动线看对手会用哪些牌继续。

**[下载 Windows x64 标准版 v0.2.0](https://github.com/tyRant-yun/riverline/releases/download/v0.2.0/Riverline-0.2.0-win-x64.exe)**　[安装与校验](https://tyrant-yun.github.io/riverline/windows/)　[在线体验河牌案例](https://tyrant-yun.github.io/riverline/#case)　[English](README.en.md)

Windows 11 x64 · 63.73 MB · CPU 可独立运行 · NVIDIA GPU 可选 · 仅供离桌研究与练习

标准版使用电脑已有的 Microsoft Edge WebView2 运行时。未安装或准备离线装机时，下载 [完整离线版 · 358.40 MB](https://github.com/tyRant-yun/riverline/releases/download/v0.2.0/Riverline-0.2.0-win-x64-offline.exe)。两版功能相同，任选一个。

## 让自己的 AI 安装

把下面这句话发给能下载文件、操作本机的 Agent。

> 请按 https://github.com/tyRant-yun/riverline/blob/v0.2.0/INSTALL-AGENT.md 在这台 Windows 电脑安装并启动 Riverline 和当前 Agent 的研究技能，校验文件，等我亲自开启只读权限后检查连接。

[安装步骤](https://github.com/tyRant-yun/riverline/blob/v0.2.0/INSTALL-AGENT.md) · [研究 Skill 下载](https://github.com/tyRant-yun/riverline/releases/download/v0.2.0/riverline-research-0.2.0.zip) · [CLI 与 MCP](docs/research-agent.md)

启动后可在 AI 悬浮球共享当前视图，追问「这手牌为什么要混合下注？」或对照河牌 Node Lock 实验。内置助手支持自带模型密钥。云模型可能收到研究数据，请核对参数后再确认求解。

[![Riverline 河牌工作台，左侧为全范围策略矩阵，右侧为选中手牌的组合频率和行动 EV](site/media/matrix.webp)](https://tyrant-yun.github.io/riverline/#demo)

*早期工作台实拍，点击观看 [64 秒演示](https://tyrant-yun.github.io/riverline/#demo)。[查看当前版本变更](https://github.com/tyRant-yun/riverline/releases/tag/v0.2.0)*

## 同一张河牌，下注变大，谁还会跟？

公共牌 **Q♥ 8♥ 5♣ 2♠ J♦**，底池 10 bb，有效后手 30 bb。先行动方（OOP）下注后，后行动方（IP）在这组范围里的整体反应如下。

| OOP 下注 | IP 跟注 | IP 弃牌 | 看哪些组合留下 |
| --- | ---: | ---: | --- |
| 3.3 bb · 33% 底池 | 72.8% | 27.2% | [小注矩阵](site/media/call33.webp) |
| 7.5 bb · 75% 底池 | 54.7% | 45.3% | [中注矩阵](site/media/call75.webp) |
| 12.5 bb · 125% 底池 | 41.5% | 58.5% | [超池矩阵](site/media/call125.webp) |

从小注换到超池下注，跟注率下降 **31.3 个百分点**。这还不能告诉你 A♣Q♣ 应该下多大。选中 AQs，再点到具体花色，比较过牌和各档下注的 EV，就能把单手决策和对手整个范围的反应联系起来。

这组结果来自固定的无抽水河牌示例，面对下注只能跟注或弃牌。[双方范围与行动树](https://tyrant-yun.github.io/riverline/#settings) · [原始参数](site/media/case.json)

## 第一次使用

1. **校验后启动。** 在下载目录运行下方命令（离线版请替换为实际文件名），与 [SHA256.txt](https://github.com/tyRant-yun/riverline/releases/download/v0.2.0/SHA256.txt) 中同名文件比对。EXE 未附 Windows 发布者签名，请保留系统安全防护。校验不符时停止运行。
2. **先打开一份现成的解。** 在「研究」中选择「打开入门解库」。点选有颜色的矩阵格，沿行动线进入下一步，再返回原节点换一个下注尺度。
3. **自己算一手。** 按[河牌教程](https://tyrant-yun.github.io/riverline/quick-start/)输入 AA、QQ 对 KK，在「行动树」设置半池下注。到「计算」选择 CPU，预检资源后点「开始分析并保存」。以后从「打开研究」重看。

```powershell
Get-FileHash .\Riverline-0.2.0-win-x64.exe -Algorithm SHA256
```

## 计算和保存有什么改善？

- **减少求解结束后的等待。** CPU 快速保存并行写入翻牌完整档，默认省去额外复算和整档重放。需要验证存档策略时，请在计算前勾选「独立复核存档」。
- **按需要选择体积和精度。** CPU 默认使用 S3 精简档。日常复盘可从精简开始，对量化敏感时比较标准或完整档。已有研究可在本地重开，断网仍能使用。
- **先判断这棵树能不能算。** 翻牌、转牌、河牌均可从 CPU 起算。可选 GPU Beta 用于符合条件的翻牌局面，先做显存预检。遇到资源不足请先减少下注档位或加注层数。

| CPU 样本 | 优化前 | 快速保存后 | 其中保存耗时 |
| --- | ---: | ---: | ---: |
| 单加注底池 | 80.643 秒 | **11.162 秒** | 71.994 → 2.749 秒 |
| 3-bet 底池 | 15.651 秒 | **2.401 秒** | 13.871 → 0.661 秒 |

表中时间从任务派发到重开存档并首次查到策略。两组均为 Solver 单次基准，i7-14700HX、318,852 个节点、S3 完整档，未计桌面界面。默认精简档、其他硬件和更大行动树的用时会不同。[测试条件、存档误差与适用范围](https://tyrant-yun.github.io/riverline/performance/) · [原始对照](https://github.com/tyRant-yun/riverline-solver/blob/1b76258357e59e7d560677fc1330608f7188faec/benchmarks/flop_save/README.md)

## 保存研究、升级和排错

本次升级请先导出重要研究，关闭旧程序，手动下载上方任一 EXE。旧程序读取新版 Standard 研究的兼容性尚未验证。本版支持后续签名增量更新，可在「更多」中检查。

[研究库与常见问题](docs/user/README.md) · [离线使用、更新和回退](https://tyrant-yun.github.io/riverline/windows/) · [历史版本](https://github.com/tyRant-yun/riverline/releases) · [报告问题](https://github.com/tyRant-yun/riverline/issues/new/choose)

## 阅读源码与参与开发

[文档导航](docs/README.md) · [开发启动与贡献](CONTRIBUTING.md) · [按功能找源码](docs/source-map.md) · [AI 导航](llms.txt) · [官网](https://tyrant-yun.github.io/riverline/)

本仓维护 Windows 产品和公开发行。[Solver](https://github.com/tyRant-yun/riverline-solver) 负责算法与原生存档，[Bot](https://github.com/tyRant-yun/riverline-bot) 负责练习对手。各自的版本和接入位置见[组件地图](docs/current-status.md)。
