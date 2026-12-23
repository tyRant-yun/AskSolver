<div align="center">

<img src="site/media/asksolver.svg" alt="" width="48">

# AskSolver

**Ask. Solve. Understand.**

AskSolver is a poker learning and research platform powered by a local solver and an AI research assistant.

[**Windows v0.2.2 · pre-rename release**](https://github.com/tyRant-yun/asksolver/releases/download/v0.2.2/Riverline-0.2.2-win-x64.exe) · [Ask your AI to install](#install) · [First solve](https://tyrant-yun.github.io/asksolver/en/quick-start/) · [Website](https://tyrant-yun.github.io/asksolver/en/) · [简体中文](README.md)

Windows 11 x64 · Chinese interface · CPU or optional NVIDIA GPU · Off-table study only

</div>

![The assistant reads 7♠7♥ on Q♠ 8♥ 4♦. The right panel compares the selected combo with the entire big blind range.](docs/media/v0.2.0/shared.png)

[Download the 22-second demo · WebM](docs/media/v0.2.0/shared-view.webm?raw=1) · [Full strategy grid](docs/media/v0.2.0/flop-77.png) · [Release notes](https://github.com/tyRant-yun/asksolver/releases/tag/v0.2.2)

## How much does bet size matter with pocket sevens?

Six-handed, 100 bb deep. BTN opens to 2.5 bb. You hold **7♠7♥** in the big blind, 3-bet to 11 bb and get called. The flop comes **Q♠ 8♥ 4♦** with 22.5 bb in the pot and 89 bb behind.

Select **77** in the grid, then **7♠7♥**. The big blind’s range favors the larger bet, yet this combo bets small **92.2%** of the time.

| BB action | Range frequency | 7♠7♥ frequency | 7♠7♥ action EV |
| --- | ---: | ---: | ---: |
| Check | 1.9% | 1.3% | 3.9474 bb |
| Bet 5.63 bb | 40.1% | **92.2%** | 3.9656 bb |
| Bet 16.88 bb | 58.0% | 6.6% | 3.9618 bb |

Using unrounded expected values (EVs), the two bets differ by just **0.0037 bb**. The frequency gap can make the cost of switching sizes look larger than it is. This example uses hand-picked ranges and a specific betting tree. [Reproduce the solve and check its accuracy](docs/examples/bb-77.md#english)

### Ask about the hand on screen

> Why does this combo bet small so often? Compare both bet sizes with 7♠7♦. Then show me the turn report if both players check.

Open the **AI 研究助手** bubble to check the selected combo against the solver. Switch to 7♠7♦ and the small-bet frequency drops to **77.2%**. Follow check → check to compare 49 possible turns for the two ranges. Conditioning on a specific hand such as 7♠7♥ removes additional cards.

![Turn report after check–check. Each column shows BB’s check and bet frequencies on one turn card.](docs/media/v0.2.0/report.png)

### Should I bet more if my opponent overfolds?

In a separate river study on **J♠ 7♦ 2♣ 9♥ 4♠**, the pot is 20 bb with 80 bb behind. Use **Node Lock** to raise the in-position player’s (IP) fold frequency against a 15 bb bet by 10 percentage points. Solve again from **before** the out-of-position player (OOP) bets.

| Metric | Original | Locked |
| --- | ---: | ---: |
| OOP opening bet frequency | 22.482% | **52.012%** |
| OOP range EV at the river root | 9.1804 bb | **9.6363 bb** |
| IP fold frequency under each solution’s reach weights | 45.433% | 53.529% |

**Why did folds rise by only 8.096 percentage points?** The lock hits 55.433% under the original weights. OOP now bets a different mix of hands. Card removal changes how often each IP combo faces that bet, bringing the new weighted average to 53.529%.

![River Node Lock comparison showing the original strategy, the constrained solution and the change in EV and frequencies.](docs/media/v0.2.0/river-lock.png)

This version supports local experiments on fully reconstructable river trees. The ranges entering the experiment stay fixed. [Reproduce the experiment](docs/examples/river-lock.md#english) · [View the resulting strategy](docs/media/v0.2.0/river-strategy.png)

## Install

**Ask your own AI.** Send this to an agent that can download files and run local programs.

> Follow https://github.com/tyRant-yun/asksolver/blob/v0.2.2/INSTALL-AGENT.md to install Riverline v0.2.2 (before the rename) and its research skill for this agent on my Windows PC. Verify the files, start the app and wait for me to grant read-only access before testing.

[Setup guide](https://github.com/tyRant-yun/asksolver/blob/v0.2.2/INSTALL-AGENT.md) · [Research skill ZIP](https://github.com/tyRant-yun/asksolver/releases/download/v0.2.2/riverline-research-0.2.2.zip)

**Install manually.** Choose the standard EXE (63.78 MB) with Microsoft Edge WebView2 or the [offline EXE (358.45 MB)](https://github.com/tyRant-yun/asksolver/releases/download/v0.2.2/Riverline-0.2.2-win-x64-offline.exe) to include the runtime. Both have the same features.

<details>
<summary>Verify your download or upgrade an older version</summary>

Both EXEs are unsigned. Keep Windows protections enabled. Run this command in the download folder, substituting the offline filename if necessary. Stop if the hash differs from the matching entry in [SHA256.txt](https://github.com/tyRant-yun/asksolver/releases/download/v0.2.2/SHA256.txt).

```powershell
Get-FileHash .\Riverline-0.2.2-win-x64.exe -Algorithm SHA256
```

v0.2.1 can download the signed update from within the app. After the download finishes, close the app and reopen the same EXE to apply it. [Installation and rollback](https://tyrant-yun.github.io/asksolver/en/windows/)

</details>

## Choose how to study

- **On your own.** Open 研究 → 打开入门解库 to explore a starter solution. Follow the action to inspect frequencies, equity and EV. Set your own ranges and bet sizes, check resources and save a solve. Local solving and review work offline without an API key.
- **Built-in assistant.** Configure a provider and key in 模型设置. Ask follow-ups, start or branch conversations and opt into saved preferences. Confirm solves, locks and cancellations in the app.
- **External agent.** Use the [research skill](skills/asksolver-research/SKILL.md) with [CLI or MCP](docs/research-agent.md). In 打开研究 → AI 接入 choose 只读 (read-only). Open the AI bubble in a study and select 共享当前视图 to share your selection. In AI 接入, choose 进入 AI 演示 to allow navigation. Previewing or submitting a solve or lock requires 读写与计算. Stopping view sharing leaves library access active. Choose 关闭 in AI 接入 to revoke it.

Cloud providers may receive questions, ranges and strategies. Regular chats are stored unencrypted on this PC. Temporary chats stay out of history but still send data to the model. Check AI explanations against the solver.

## Compute and storage

CPU solves can start on any postflop street. NVIDIA GPU Beta supports selected flop spots with a VRAM check. CPU flop studies default to Compact, with Standard and Full also available.

The flop example had **395,892 public nodes**. After 220 CPU iterations the archive audit measured half NashConv at **0.0872%** of the pot. The Full archive took **166.69 MB**. [Hardware, save times and storage accuracy](https://tyrant-yun.github.io/asksolver/en/performance/)

## Development

This repository covers the desktop app, research services, AI and releases. [Solver](https://github.com/tyRant-yun/asksolver-core) maintains algorithms and native archives. [Bot](https://github.com/tyRant-yun/asksolver-bot) maintains practice opponents.

<details>
<summary>How the desktop and both AI options access the solver</summary>

```mermaid
flowchart TD
    App["Desktop"] --> Core["Research services"]
    Chat["Built-in assistant"] --> Core
    Agent["External agent"] --> Tools["CLI / MCP"] --> Core
    Core --> Model["Ranges and bet sizing"]
    Core --> Data["Library and analysis"]
    Core --> Job["Solve and Node Lock jobs"]
    Job --> CPU["CPU Solver"]
    Job --> GPU["GPU Solver · Beta"]
```

</details>

[Documentation](docs/README.md) · [Contributing](CONTRIBUTING.md) · [Architecture](docs/architecture.md) · [Components](docs/current-status.md) · [Data sources](docs/data-sources.md) · [Agent guide](llms.txt) · [Report an issue](https://github.com/tyRant-yun/asksolver/issues/new/choose)
