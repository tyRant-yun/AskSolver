<div align="center">
<img src="site/media/asksolver.svg" alt="AskSolver" width="72">

# AskSolver

**Ask. Solve. Understand.**

A local Texas Hold’em solver and AI research workbench. Solve your own ranges and betting trees, investigate individual decisions, and turn opponent deviations into verifiable experiments.

[**Download Windows v0.3.9**](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.9/AskSolver-0.3.9-win-x64.exe) · [Website](https://tyrant-yun.github.io/AskSolver/en/) · [Quick start](https://tyrant-yun.github.io/AskSolver/en/quick-start/) · [Connect AI](#connect-ai) · [中文](README.md)

Windows 11 x64 · Local CPU solver · NVIDIA GPU Beta · Off-table study only

</div>

[![Actual AskSolver workbench: strategy matrix, exact combo and local evidence](site/media/workbench.webp)](site/media/workbench.webp)

*Real archived educational study and evidence replay. [Verify the local receipt](site/media/workbench-evidence.json). Not a live model response; screenshot evidence and release provenance are recorded separately.*

## What can I do with it?

| Research question | AskSolver capability |
| :--- | :--- |
| What if I use my own ranges and bet sizes? | Weighted range editor, heads-up postflop tree, bet and raise configuration, resource check and local archive |
| Why does this hand check or bet? | Strategy matrix, exact combos, action frequencies, equity and EV, blockers and hand groups |
| What changes after another action or board card? | Action history, dealt-card branches and board reports, within the archive’s actual coverage |
| How should I respond to opponent deviations? | Supported river Node Lock, preview and re-solve, original and derived study comparison |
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

## Install

1. [Standard EXE (69.31 MB)](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.9/AskSolver-0.3.9-win-x64.exe) uses the installed Microsoft Edge WebView2 Runtime.
2. For offline setup or a missing runtime, use the [offline EXE (363.98 MB)](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.9/AskSolver-0.3.9-win-x64-offline.exe). Both variants offer the same features.
3. Compare file hashes with [SHA256.txt](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.9/SHA256.txt); stop on a mismatch. The EXEs are unsigned by a Windows publisher; keep system protections enabled.
4. Open the research workspace and start with a saved study or the [river tutorial](https://tyrant-yun.github.io/AskSolver/en/quick-start/). No model API key is required.

Please download the EXE manually. This release uses a separate workspace. Earlier versions cannot receive v0.3.9 through delta updates. Studies use %LOCALAPPDATA%\AskSolver\PolicyV1. Older workspaces stay in place without automatic migration.

[Installation, update and rollback guide](https://tyrant-yun.github.io/AskSolver/en/windows/) · [v0.3.9 release notes](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.3.9)

Full Windows installation testing was not completed. Both editions require WebView2. The offline EXE includes the runtime installer.

## Connect AI

- **Built-in assistant:** Configure OpenAI, DeepSeek or a compatible tool-calling API in the research assistant. Ask about a current board, action line or combo, or prepare a solve. Choose a temporary or persisted conversation.
- **External agent:** Codex, Claude Code and other agents with local commands or MCP can use the same study service. Start with read-only authorization; share a current node and combo explicitly. Computation, locking and job operations require corresponding access.

Ask an agent that can access your Windows PC to install the application:

> Follow https://github.com/tyRant-yun/AskSolver/blob/v0.3.9/INSTALL-AGENT.md to install AskSolver and its research skill for this agent on my Windows PC. Verify the files, start the app and wait for me to grant read-only access before testing.

[Version-pinned installation guide](https://github.com/tyRant-yun/AskSolver/blob/v0.3.9/INSTALL-AGENT.md) · [Research skill ZIP](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.9/asksolver-research-0.3.9.zip) · [Source CLI / MCP contract](docs/research-agent.md)

Your model provider may receive research data, questions and context. A temporary conversation is not saved locally, but still sends requests to the chosen provider. Manual local solving and browsing do not require a model API. Do not treat unmodeled actions as exact EV or unavailable data as zero.

## Scope and version boundaries

| Component | Availability |
| :--- | :--- |
| CPU | Two-player postflop; start on the flop, turn or river. Resource and archive mode depend on the study |
| GPU Beta | Supported NVIDIA CUDA/NVML flop configurations: heads-up, no rake, equal effective stacks; FP32 default; refuse insufficient resources |
| Node Lock | River windows and eligible [budgeted flop and turn CPU windows](docs/examples/postflop-window-lock.md) require complete verifiable continuations; this is not full-tree GPU retraining. |
| Study archive | Strategy and reports depend on solved nodes, encoding, reach and stored coverage; missing data is not zero |
| Current source | v0.3.9 is available. CPU and GPU studies can save strategy directly. On reopen, inspect action frequencies while EV and equity load for the selected node. Pending values are not treated as zero. Subsequent source changes are tracked separately. |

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
