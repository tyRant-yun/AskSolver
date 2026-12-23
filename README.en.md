# Riverline · Heads-up Texas Hold’em postflop solver

**Study postflop GTO strategies offline on Windows.** Enter two ranges and a betting tree, compare the expected value (EV) of each action, then follow a bet to see which hands call.

**[Windows x64 standard EXE · v0.2.0](https://github.com/tyRant-yun/riverline/releases/download/v0.2.0/Riverline-0.2.0-win-x64.exe)** · [Verify and install](https://tyrant-yun.github.io/riverline/en/windows/) · [Try the river example](https://tyrant-yun.github.io/riverline/en/#case) · [简体中文](README.md)

Windows 11 x64 · 63.73 MB · CPU only or optional NVIDIA GPU · Chinese app interface · Off-table study only

The standard EXE uses your installed Microsoft Edge WebView2 Runtime. If it is missing or you are setting up an offline PC, choose the [offline EXE · 358.40 MB](https://github.com/tyRant-yun/riverline/releases/download/v0.2.0/Riverline-0.2.0-win-x64-offline.exe). Both editions have the same features.

## Ask your AI to install Riverline

Send this to an agent that can download files and run local programs.

> Follow https://github.com/tyRant-yun/riverline/blob/v0.2.0/INSTALL-AGENT.md to install Riverline and its research skill for this agent on my Windows PC. Verify the files, start the app and wait for me to grant read-only access before testing.

[Installation steps](https://github.com/tyRant-yun/riverline/blob/v0.2.0/INSTALL-AGENT.md) · [Research skill ZIP](https://github.com/tyRant-yun/riverline/releases/download/v0.2.0/riverline-research-0.2.0.zip) · [CLI and MCP](docs/research-agent.md)

Once you share the current view, ask about the selected hand or compare river Node Lock results. The in-app assistant accepts your own API key. Cloud providers may receive study data. Review settings before confirming a solve.

[![Riverline strategy grid and the selected combo’s action frequencies and EV](site/media/matrix.webp)](https://tyrant-yun.github.io/riverline/en/#demo)

*Earlier workbench build. [Watch the 64-second walkthrough with English captions](https://tyrant-yun.github.io/riverline/en/#demo) · [Current release notes](https://github.com/tyRant-yun/riverline/releases/tag/v0.2.0)*

## Who calls a bigger river bet?

The board is **Q♥ 8♥ 5♣ 2♠ J♦** with 10 bb in the pot and 30 bb effective. Here is how the in-position player (IP) responds across the entire range after the out-of-position player (OOP) bets.

| OOP bet | IP calls | IP folds | Inspect the response |
| --- | ---: | ---: | --- |
| 3.3 bb · 33% pot | 72.8% | 27.2% | [Small bet](site/media/call33.webp) |
| 7.5 bb · 75% pot | 54.7% | 45.3% | [Larger bet](site/media/call75.webp) |
| 12.5 bb · 125% pot | 41.5% | 58.5% | [Overbet](site/media/call125.webp) |

Calling frequency falls by **31.3 percentage points**. Which size should A♣Q♣ choose? Select AQs, pick the exact suits, and compare the EV of checking and betting at each size. The example uses fixed ranges, no rake and no raises. [View ranges and tree](https://tyrant-yun.github.io/riverline/en/#settings) · [Raw inputs](site/media/case.json)

## Your first session

1. **Verify your EXE.** In PowerShell, run the command below in the download folder. Substitute the offline filename if needed. Compare the result with the hash for that filename in [SHA256.txt](https://github.com/tyRant-yun/riverline/releases/download/v0.2.0/SHA256.txt). The EXE has no Windows publisher signature. Keep security protections on and stop if the hash differs.
2. **Start with a saved solution.** In Study (研究), open the starter library (打开入门解库). Select a colored cell, follow a bet and step back to try another size.
3. **Solve AA and QQ against KK.** Use the [river tutorial](https://tyrant-yun.github.io/riverline/en/quick-start/). Set a half-pot bet in 行动树, choose CPU in 计算, run 预检资源, then click 开始分析并保存. Reopen the result with 打开研究.

```powershell
Get-FileHash .\Riverline-0.2.0-win-x64.exe -Algorithm SHA256
```

## How long until I can inspect a strategy?

CPU fast save writes Full flop archives in parallel and skips the extra evaluation and replay by default. Select 独立复核存档 before solving if you need an independent check of the saved strategy.

| CPU example | Before | Fast save | Save stage alone |
| --- | ---: | ---: | ---: |
| Single-raised pot | 80.643 s | **11.162 s** | 71.994 → 2.749 s |
| 3-bet pot | 15.651 s | **2.401 s** | 13.871 → 0.661 s |

Each time covers job dispatch through the first strategy query after reopening the archive. One Solver run per configuration on an i7-14700HX, 318,852 nodes, S3 Full. Desktop UI time is excluded. The app defaults to Compact. Other trees and devices will vary. [Measurement details and storage trade-offs](https://tyrant-yun.github.io/riverline/en/performance/) · [Original results](https://github.com/tyRant-yun/riverline-solver/blob/1b76258357e59e7d560677fc1330608f7188faec/benchmarks/flop_save/README.md)

## Compute, save and update

- Start on the flop, turn or river with CPU. GPU Beta is optional for supported flop spots. Check resources before solving and offer fewer bet sizes or limit raises if the tree exceeds your budget.
- Start with Compact for everyday CPU studies. Consider Standard or Full when quantization matters. Reopen your saved studies offline.
- Export important studies, close the older app and download either EXE manually for this upgrade. Older versions may not open new Standard studies. Check 更多 (More) for future signed delta updates.

[Installation and rollback](https://tyrant-yun.github.io/riverline/en/windows/) · [Releases](https://github.com/tyRant-yun/riverline/releases) · [Report an issue](https://github.com/tyRant-yun/riverline/issues/new/choose)

## Explore the project

[Website](https://tyrant-yun.github.io/riverline/en/) · [Documentation](docs/README.md) · [Contributing](CONTRIBUTING.md) · [Source map](docs/source-map.md) · [AI navigation](llms.txt)

This repository owns the Windows app, website and releases. [Solver](https://github.com/tyRant-yun/riverline-solver) owns the algorithms and native archives. [Bot](https://github.com/tyRant-yun/riverline-bot) owns practice opponents. See the [component map](docs/current-status.md) for integration versions.
