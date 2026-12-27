<div align="center">
<img src="site/media/asksolver.svg" alt="AskSolver" width="72">

# AskSolver

**Ask. Solve. Understand.**

A local Texas Hold’em solver and AI research workbench. Solve your own ranges and betting trees, investigate individual decisions, and turn opponent deviations into verifiable experiments.

> **[v0.4.0 · Windows 11 x64](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.4.0)** · 2026-12-27 UTC · [Standalone installer](https://github.com/tyRant-yun/AskSolver/releases/download/v0.4.0/AskSolver-0.4.0-win-x64.exe) · [Research skill](https://github.com/tyRant-yun/AskSolver/releases/download/v0.4.0/asksolver-research-0.4.0.zip) · [SHA256.txt](https://github.com/tyRant-yun/AskSolver/releases/download/v0.4.0/SHA256.txt)

[Installation and workspace](#windows-workspace) · [Website](https://tyrant-yun.github.io/AskSolver/en/) · [Quick start](https://tyrant-yun.github.io/AskSolver/en/quick-start/) · [Connect AI](#connect-ai) · [中文](README.md)

Windows 11 x64 · Local CPU solver · NVIDIA GPU Beta · Off-table study only

</div>

[![Actual AskSolver workbench: strategy matrix, exact combo and local evidence](site/media/workbench.webp)](site/media/workbench.webp)

*Real archived educational study and evidence replay. [Verify the local receipt](site/media/workbench-evidence.json). Not a live model response; screenshot evidence and release provenance are recorded separately.*

## What can I do with it?

| Research question | AskSolver capability |
| :--- | :--- |
| What if I use my own ranges and bet sizes? | Set both ranges in Range Studio. Import percentages or 0–1 weights and choose between a raise to 2.5× and a percentage of the pot after calling. |
| Why does this hand check or bet? | Strategy matrix, exact combos, action frequencies, equity and EV, blockers and hand groups |
| What changes after another action or board card? | Action history, dealt-card branches and board reports, within the archive’s actual coverage |
| How should I respond to opponent deviations? | Choose a flop, turn or river decision in an exact study. Reduce bluff frequencies for specific combos and compare best responses. |
| How did I play that practice hand? | Once the hand ends, review your decision with the coach and check frequencies and available action EVs against the linked study. |
| Can an agent help me investigate a study? | In-app model API or external Skill / CLI / MCP, using the same local study service and access controls |

**AI does not replace the solver.** Ask a question, inspect the real numerical evidence, and decide whether to change conditions and solve again. Each reading belongs to a specific archive, node, combo and unit; model explanations can be wrong and should be verified.

## Two real research questions

### 01 · A range and an exact combo can play differently

The workbench above shows a separate river node-lock derivative: 9♣ 6♠ 2♦ A♣ 3♥, 22.5 bb pot. Selecting OOP’s 7♥7♠ gives:

| Action | OOP range | 7♥7♠ | Combo action EV |
| :--- | ---: | ---: | ---: |
| Bet 16.88 bb | 40.2% | 1.9% | 8.504 bb |
| Check | 59.8% | **98.1%** | 11.038 bb |

The raw action EV gap is **2.534137 bb**, given the recorded continuation policy. The figures are from an actual local tool receipt. Reach weights, strategy probabilities and action EV are distinct.

In another reproducible [BB77 flop study](docs/examples/bb-77.md), two bet sizes have very different frequencies but their action EV gap is only about 0.0037 bb. A strategy’s colors alone do not tell you the cost of switching actions.

### 02 · If the opponent folds 10 percentage points more, what changes?

A separate educational study: river J♠ 7♦ 2♣ 9♥ 4♠, 20 bb pot, 80 bb effective stack. Increase IP’s fold frequency versus a 75%-pot bet by ten points using original reach weights, then re-solve from before OOP’s opening decision.

| Metric | Original | Derived |
| :--- | ---: | ---: |
| OOP opening bet | 22.482% | **52.012%** |
| OOP root range EV | 9.1804 bb | **9.6363 bb** |
| IP fold on original reach weights | 45.433% | 55.433% |
| IP fold on each solution’s reach | 45.433% | 53.529% |

Why does the observed fold frequency increase by 8.096 points rather than ten? Re-solving changes the hands used to bet. Card removal changes the joint reaching weights, so the new measured frequency differs. [Full experiment, inputs and limitations](docs/examples/river-lock.md).

This is a local river experiment with reaching ranges fixed before the window, not a full-game equilibrium re-solve from the flop.

**Further study:** [Read your first river query](https://tyrant-yun.github.io/AskSolver/en/study-first-query/) · [Frequency versus action EV](https://tyrant-yun.github.io/AskSolver/en/study-bb77/) · [Node Lock and reaching weights](https://tyrant-yun.github.io/AskSolver/en/study-river-lock/) · [Understand GPU benchmark timing](https://tyrant-yun.github.io/AskSolver/en/study-gpu-benchmark/)

## Windows workspace

**[v0.4.0 · Windows 11 x64](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.4.0)** · 2026-12-27 UTC

One standalone EXE for Windows 11 x64 includes CEF. No separate WebView2, browser or CPython installation is required.

[Standalone installer](https://github.com/tyRant-yun/AskSolver/releases/download/v0.4.0/AskSolver-0.4.0-win-x64.exe) · [Research skill](https://github.com/tyRant-yun/AskSolver/releases/download/v0.4.0/asksolver-research-0.4.0.zip) · [SHA256.txt](https://github.com/tyRant-yun/AskSolver/releases/download/v0.4.0/SHA256.txt)

In the download folder, use PowerShell to compare each SHA-256 with the matching entry in this release’s list. The skill is optional for agent access.

```powershell
Get-FileHash -Algorithm SHA256 .\AskSolver-0.4.0-win-x64.exe
Get-FileHash -Algorithm SHA256 .\asksolver-research-0.4.0.zip
```

The EXE has no Windows publisher signature. Separate tickets verify the installer and the update package. Keep Windows protections enabled. Stop if the source is uncertain or a hash differs.

Please download the EXE manually. Older versions do not upgrade to DesktopV1 automatically. There are no cross-channel delta updates. Keep the previous installation, PolicyV1 and your studies intact. Data is not migrated automatically.

Run the verified installer. Reopen the workbench from the path below. Studies are stored in the adjacent data folder.

`%LOCALAPPDATA%\AskSolver\DesktopV1\AskSolver.exe`

[Installation guide](https://tyrant-yun.github.io/AskSolver/en/windows/) · [Agent setup](https://github.com/tyRant-yun/AskSolver/blob/v0.4.0/INSTALL-AGENT.md)

> Follow https://github.com/tyRant-yun/AskSolver/blob/v0.4.0/INSTALL-AGENT.md to install AskSolver and its research skill for this agent on my Windows PC. Verify the files, start the app and wait for me to grant read-only access before testing.

**[v0.3.9 withdrawn](https://tyrant-yun.github.io/AskSolver/en/known-issues/)**  In v0.3.9, GPU solves using the unified strategy archive can fail before video memory is measured. This error alone does not establish a VRAM shortage or damage to all saved studies. Keep your installation, studies and workspace in place. Do not delete, migrate or overwrite PolicyV1 with an older version.

## Connect AI

- **Built-in assistant:** Configure OpenAI, DeepSeek or a compatible tool-calling API in the research assistant. Ask about a current board, action line or combo, or prepare a solve. Choose a temporary or persisted conversation.
- **External agent:** Codex, Claude Code and other agents with local commands or MCP can use the same study service. Start with read-only authorization; share a current node and combo explicitly. Computation, locking and job operations require corresponding access.

[Source CLI / MCP contract](docs/research-agent.md)

Your model provider may receive research data, questions and context. A temporary conversation is not saved locally, but still sends requests to the chosen provider. Manual local solving and browsing do not require a model API. Do not treat unmodeled actions as exact EV or unavailable data as zero.

## Scope and version boundaries

| Component | Availability |
| :--- | :--- |
| CPU | Two-player postflop; start on the flop, turn or river. Resource and archive mode depend on the study |
| GPU Beta | Supported NVIDIA CUDA/NVML flop configurations: heads-up, no rake, equal effective stacks; FP32 default; refuse insufficient resources |
| Node Lock | River windows and eligible [budgeted flop and turn CPU windows](docs/examples/postflop-window-lock.md) require complete verifiable continuations; this is not full-tree GPU retraining. |
| Study archive | Strategy and reports depend on solved nodes, encoding, reach and stored coverage; missing data is not zero |
| Distribution | [v0.4.0](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.4.0) uses a separate DesktopV1 workspace. Check the running version separately. |

The public release, pinned native engine, current main source and the worker actually running on a PC are separate identities. [Current status and version evidence](docs/current-status.md) · [CPU/GPU performance and storage evidence](https://tyrant-yun.github.io/AskSolver/en/performance/)

## Architecture and contributions

This repository owns the product and research service; the numerical core and practice opponent are independent.

```mermaid
flowchart LR
  A[Desktop workbench] --> R[Research service]
  B[Built-in AI] --> R
  C[External agents] --> D[CLI / MCP] --> R
  R --> L[Study archive / queries]
  R --> J[Solve and controlled experiment jobs]
  J --> S[CPU Solver]
  J --> G[GPU Solver Beta]
```

| Repository | Responsibility |
| :--- | :--- |
| [AskSolver](https://github.com/tyRant-yun/AskSolver) | Product, research API, AI interface and releases |
| [AskSolver-Core](https://github.com/tyRant-yun/AskSolver-Core) | Algorithms, CUDA, archive format and reproducible benchmarks |
| [AskSolver-Bot](https://github.com/tyRant-yun/AskSolver-Bot) | Practice opponents, strategy packs and offline evaluation |

[Development](CONTRIBUTING.md) · [Docs](docs/README.md) · [Architecture](docs/architecture.md) · [Source map](docs/source-map.md) · [Data sources](docs/data-sources.md) · [AI index](llms.txt) · [Report an issue](https://github.com/tyRant-yun/AskSolver/issues/new/choose)

## License

First-party software and engineering documentation are licensed under [AGPL-3.0-or-later](LICENSE). Third-party code, datasets, ranges and brand assets retain their own terms; see the [licensing scope and provenance](LICENSE-SCOPE.md).
