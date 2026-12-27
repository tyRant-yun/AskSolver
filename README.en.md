<div align="center">
<img src="site/media/asksolver.svg" alt="" width="68">

# AskSolver

**Take a hand you can't explain. Find out why it plays that way.**

An open-source heads-up postflop workbench. Set the ranges and betting tree, solve locally, then compare strategy, EV and opponent deviations on the same action line. The optional AI coach reads solver evidence; it doesn't generate the numbers.

**<a href="https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.0/AskSolver-0.5.0-win-x64.exe">Download for Windows 11 x64</a>** · [Star AskSolver on GitHub](https://github.com/tyRant-yun/AskSolver)

[Try a precomputed study](https://tyrant-yun.github.io/AskSolver/en/sandbox/?case=bb77) · [Watch the 48-second film](https://tyrant-yun.github.io/AskSolver/en/#film) · [中文](README.md)

</div>

[![Installed workbench: selecting 77 on Q♠ 8♥ 4♦ shows six suit combinations beside the range matrix](docs/media/v0.5/bb77-en.png)](docs/media/v0.5/bb77-en.png)

Download: [v0.5.0](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.5.0) · [SHA256.txt](https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.0/SHA256.txt). The screenshot and case results below were collected on a **0.5.0 candidate build before release**, with their original provenance retained. The film was recorded on 0.4.0 with supplementary 0.3.8 material; a matching board does not mean identical ranges or frequencies.

## First study: should pocket sevens bet big?

1. [Open Q♠ 8♥ 4♦](https://tyrant-yun.github.io/AskSolver/en/sandbox/?case=bb77). The BB and button are in a three-bet pot, 22.5 bb in the middle with 89 bb behind. The browser explores saved positions: no account, API key or live solve.
2. **Start with the range, then select 77.** The BB bets 5.63 bb **40.17%** of the time across its range. At that same node 7♠7♥ uses the small bet **92.42%**; 7♠7♦ uses it **77.11%**. A hand class can conceal meaningful suit differences.
3. **“Rare” doesn't automatically mean “costly.”** For 7♠7♥ the small bet and the 16.88 bb bet have fixed-continuation EVs of 3.96685 and 3.96203 bb. The observed gap is **0.00481 bb**, not a guarantee of per-combo accuracy.
4. Follow **small bet → call → K♣**. The turn report counts 49 possible public cards *before* you fix private cards. [Reproduce the inputs, actions and readings](docs/examples/0.5-studies.md)

To change a bet size, either range or the board, install the desktop app and create a study from the inputs above. You don't need a model account or a bundled sample archive.

## What if my opponent folds more?

On [J♠ 7♦ 2♣ 9♥ 4♠](https://tyrant-yun.github.io/AskSolver/en/sandbox/?case=river-lock), OOP bets 15 bb into 20 bb. Suppose IP folds **10 percentage points more** than in the baseline. Desktop Node Lock previews 160 affected combos, then produces a derived solution without overwriting the original.

| Measure | Baseline | With the lock |
| --- | ---: | ---: |
| IP fold, baseline reach weights | 45.433% | 55.433% target |
| IP fold, each solution's own reach weights | 45.433% | 53.529% observed |
| OOP bets 15 bb at the river root | 22.482% | 52.012% |

This comparison is conditional on the chosen ranges, stacks and tree. It doesn't establish that a real opponent overfolds, nor does the derived solution inherit the baseline's accuracy. [Actual lock preview and result](docs/media/v0.5/river-lock.gif) · [Rebuild both and inspect stopping criteria](docs/examples/0.5-studies.md)

## What can I study?

| Goal | Where to go | Boundary |
| --- | --- | --- |
| Model my hand | Range Studio for ranges; study setup for board, pot, stacks and actions | An input range is an assumption, not a read on someone's hidden cards |
| Find a strategy and follow it | CPU supports heads-up flop, turn and river roots; inspect suits, lines, equity and EV | NVIDIA GPU Beta covers supported heads-up, rake-free, equal-effective-stack flop configurations |
| Test a player read | Compare the original and a Node Lock experiment | River and [budgeted CPU flop/turn windows](docs/examples/postflop-window-lock.md), not full-tree GPU retraining |
| Take a lesson back to the table | Review a completed practice hand or ask the coach about your selected node | A solver-backed claim needs a matching state; missing data is not zero |

## Start on Windows

Compare the installer with the matching SHA-256 list. The EXE has no Windows publisher signature; project update tickets are a separate check. Don't disable Windows protections. DesktopV1 uses its own workspace. Older PolicyV1 installations don't receive cross-channel deltas; keep your existing studies intact. [Installation and workspaces](https://tyrant-yun.github.io/AskSolver/en/windows/) · [Known issues](https://tyrant-yun.github.io/AskSolver/en/known-issues/)

## How does the coach get its answer?

Manual study stays local. The built-in assistant accepts OpenAI, DeepSeek or a compatible tool-calling API; questions and authorized study context may go to the provider you select. Codex and Claude Code can use the same research service through the [release-matched skill](https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.0/asksolver-research-0.5.0.zip), CLI or MCP. Start read-only; inspect the state before granting compute or lock permissions. [Install the skill](https://github.com/tyRant-yun/AskSolver/blob/v0.5.0/INSTALL-AGENT.md) · [Research tools and permissions](docs/research-agent.md)

```mermaid
flowchart LR
  UI[Workbench] --> R[Local research service]
  A[Built-in coach] --> R
  E[External agent] --> T[Skill / CLI / MCP] --> R
  R --> Q[Archives and node evidence]
  R --> J[Authorized solve or lock] --> S[CPU / GPU Beta]
```

## How can I verify the numbers?

The [case record](docs/examples/0.5-studies.md) identifies the builds, inputs, stopping rules, byte checks and what was actually timed on screen. The flop study has **395,892 nodes and 134,582,266 archive bytes**, not a general promise about tree size. Both river archives were independently regenerated in an isolated desktop installation and compared byte for byte. [Performance evidence and conditions](https://tyrant-yun.github.io/AskSolver/en/performance/) · [Capability status](docs/current-status.md)

## Code, documentation and contributions

[AskSolver](https://github.com/tyRant-yun/AskSolver) owns the app and research service; [AskSolver-Core](https://github.com/tyRant-yun/AskSolver-Core) owns numerical algorithms, CUDA and archive formats; [AskSolver-Bot](https://github.com/tyRant-yun/AskSolver-Bot) owns practice opponents and offline evaluation. [Documentation](docs/README.md) · [Architecture](docs/architecture.md) · [Contributing](CONTRIBUTING.md) · [Report an issue](https://github.com/tyRant-yun/AskSolver/issues/new/choose)

First-party software and engineering documentation use [AGPL-3.0-or-later](LICENSE). Third-party code, data and brand assets keep their original terms; see [license scope](LICENSE-SCOPE.md).
