<div align="center">

<img src="site/media/asksolver.svg" alt="" width="48">

# AskSolver

**Ask. Solve. Understand.**

AskSolver 是以本地 Solver 为计算基础、以 AI 为研究入口的扑克学习与研究平台。

[**下载更名前的 Windows v0.2.2**](https://github.com/tyRant-yun/asksolver/releases/download/v0.2.2/Riverline-0.2.2-win-x64.exe) · [让 AI 安装](#安装) · [第一次求解](https://tyrant-yun.github.io/asksolver/quick-start/) · [官网](https://tyrant-yun.github.io/asksolver/) · [English](README.en.md)

Windows 11 x64 · CPU 可独立运行 · NVIDIA GPU 可选 · 仅供离桌研究与练习

</div>

![在 Q♠ 8♥ 4♦ 上选中 7♠7♥。左侧助手读取当前组合，右侧显示 BB 全范围与单手的行动频率和 EV](docs/media/v0.2.0/shared.png)

[下载 22 秒视图同步录屏 · WebM](docs/media/v0.2.0/shared-view.webm?raw=1) · [查看完整策略矩阵](docs/media/v0.2.0/flop-77.png) · [本版更新](https://github.com/tyRant-yun/asksolver/releases/tag/v0.2.2)

## 拿着 77，小注和大注差多少？

六人桌，起手 100 bb。BTN 开到 2.5 bb，你在 BB 拿 **7♠7♥**，3-bet 到 11 bb，BTN 跟注。翻牌 **Q♠ 8♥ 4♦**，底池 22.5 bb，双方还剩 89 bb。

在矩阵中选中 **77**，再点 **7♠7♥**。这份解里，BB 全范围最常下大注，单看这手牌却有 **92.2%** 的时候下小注。

| BB 行动 | 全范围频率 | 7♠7♥ 频率 | 7♠7♥ 行动 EV |
| --- | ---: | ---: | ---: |
| 过牌 | 1.9% | 1.3% | 3.9474 bb |
| 下注 5.63 bb | 40.1% | **92.2%** | 3.9656 bb |
| 下注 16.88 bb | 58.0% | 6.6% | 3.9618 bb |

用未取整的数值计算，两档下注的 EV 只差约 **0.0037 bb**。光看频率，很容易高估换一个尺度的代价。这里用的是手工选定的教学范围，换一组范围或尺度，结果也可能改变。[复现这手牌，查看范围、行动树和精度](docs/examples/bb-77.md)

### 选中一手牌，接着问 AI

> 这里为什么更常下小注？换成 7♠7♦，两档下注的频率和 EV 怎么变？如果双方都过牌，帮我打开转牌报告。

点击 **AI 研究助手** 悬浮球，就能核对当前手牌和节点数据。切换组合后，7♠7♦ 的小注频率变为 **77.2%**。继续沿「过牌 → 过牌」查看公共牌报告，可以比较 49 张候选转牌上双方范围的表现。报告按范围统计，指定 7♠7♥ 后要另计手牌阻断。

![双方过牌后的公共牌报告。每一列对应一张候选转牌，显示 BB 过牌和下注的比例](docs/media/v0.2.0/report.png)

### 对手多弃牌 10 个百分点，我应该多下注吗？

换一个独立的河牌局面 **J♠ 7♦ 2♣ 9♥ 4♠**。底池 20 bb，双方还剩 80 bb。用 **Node Lock** 调高后行动方（IP）面对 15 bb 下注的弃牌率，从先行动方（OOP）下注之前重新求解。

| 指标 | 原解 | 锁定后 |
| --- | ---: | ---: |
| OOP 首注频率 | 22.482% | **52.012%** |
| OOP 河牌起点范围 EV | 9.1804 bb | **9.6363 bb** |
| IP 面对下注的弃牌率，按各自到达范围统计 | 45.433% | 53.529% |

**为什么实际只多弃了 8.096 个百分点？** 按原解的组合权重，锁定目标 55.433% 已达到。重算后，OOP 用来下注的牌变了，受卡牌阻断影响，IP 各组合面对下注的相对权重也会变。用新权重统计，弃牌率就是 53.529%。

![Node Lock 的观察根比较，显示原档、派生档和两者的 EV 与频率差](docs/media/v0.2.0/river-lock.png)

当前版本支持可完整重建的河牌局部实验。实验起点之前的到达范围固定。[复现实验与检查结果](docs/examples/river-lock.md) · [查看派生策略](docs/media/v0.2.0/river-strategy.png)

## 安装

**让自己的 AI 安装。** 把这句话发给能下载文件、操作本机的 Agent。

> 请按 https://github.com/tyRant-yun/asksolver/blob/v0.2.2/INSTALL-AGENT.md 在这台 Windows 电脑安装并启动 Riverline v0.2.2（更名前版本）和当前 Agent 的研究技能，校验文件，等我亲自开启只读权限后检查连接。

[安装指南](https://github.com/tyRant-yun/asksolver/blob/v0.2.2/INSTALL-AGENT.md) · [单独下载研究 Skill](https://github.com/tyRant-yun/asksolver/releases/download/v0.2.2/riverline-research-0.2.2.zip)

**自己安装。** 已装 Microsoft Edge WebView2 选标准版（63.78 MB）。缺少运行时或需要离线装机，选[完整离线版（358.45 MB）](https://github.com/tyRant-yun/asksolver/releases/download/v0.2.2/Riverline-0.2.2-win-x64-offline.exe)。两版功能相同。

<details>
<summary>文件校验与旧版升级</summary>

两版 EXE 均未附 Windows 发布者签名。保留系统防护，在下载目录运行以下命令，离线版请替换文件名。与 [SHA256.txt](https://github.com/tyRant-yun/asksolver/releases/download/v0.2.2/SHA256.txt) 同名条目比对，不符时停止。

```powershell
Get-FileHash .\Riverline-0.2.2-win-x64.exe -Algorithm SHA256
```

v0.2.1 可在应用内下载签名更新。下载完成后关闭程序，再启动原 EXE 生效。[安装与回退](https://tyrant-yun.github.io/asksolver/windows/)

</details>

## 选择你的研究方式

- **独立使用。** 打开「研究 → 打开入门解库」，点选矩阵里的手牌，沿行动线查看频率、权益和 EV。也可以在范围编辑器中设置双方范围，配置下注与加注尺度，预检资源后求解并保存。离线查解和求解都无需模型密钥。
- **内置 AI。** 在悬浮球的「模型设置」配置服务商与密钥。可连续追问、新建或分叉会话、选择是否记住偏好。求解、锁定实验和取消作业都需在确认卡上操作。
- **外部 Agent。** 通过[研究 Skill](skills/asksolver-research/SKILL.md) 和 [CLI 或 MCP](docs/research-agent.md) 接入。在「打开研究 → AI 接入」选择「只读」。回到解库页，点击 AI 悬浮球里的「共享当前视图」，Agent 就能跟随选牌。要让它切换画面，在「AI 接入」选择「进入 AI 演示」。预检和提交求解或锁定实验需要「读写与计算」权限。停止共享仍保留解库权限，在「AI 接入」选择「关闭」可撤销授权。

云模型可能收到问题、范围和策略。普通会话在本机未加密保存。临时会话不写入历史，仍会向模型发送数据。请用 Solver 的实际读数核对 AI 的解释。

## 求解与存档

CPU 可从翻牌、转牌或河牌起算。NVIDIA GPU Beta 支持部分翻牌局面，运行前可预检显存。CPU 翻牌研究默认使用精简档，也可选标准档或完整档。

上面的翻牌案例有 **395,892 个公共节点**。用 CPU 计算 220 轮后，存档复核的半 NashConv 为底池的 **0.0872%**，完整档占 **166.69 MB**。[硬件、保存耗时与存档精度实测](https://tyrant-yun.github.io/asksolver/performance/)

## 开发与贡献

本仓维护桌面产品、研究服务、AI 和发行包。[Solver](https://github.com/tyRant-yun/asksolver-core) 维护求解算法与原生存档，[Bot](https://github.com/tyRant-yun/asksolver-bot) 维护练习对手。

<details>
<summary>桌面与两种 AI 如何调用求解器</summary>

```mermaid
flowchart TD
    App["桌面工作台"] --> Core["研究服务"]
    Chat["内置助手"] --> Core
    Agent["外部 Agent"] --> Tools["CLI / MCP"] --> Core
    Core --> Model["范围与行动树"]
    Core --> Data["解库与策略分析"]
    Core --> Job["求解与 Node Lock 作业"]
    Job --> CPU["CPU Solver"]
    Job --> GPU["GPU Solver · Beta"]
```

</details>

[文档](docs/README.md) · [开发启动](CONTRIBUTING.md) · [架构](docs/architecture.md) · [组件版本](docs/current-status.md) · [数据来源](docs/data-sources.md) · [AI 导航](llms.txt) · [反馈](https://github.com/tyRant-yun/asksolver/issues/new/choose)
