<div align="center">
<img src="site/media/asksolver.svg" alt="AskSolver" width="72">

# AskSolver

**Ask AI to understand your solution, not to guess how you should play.**

Open-source heads-up postflop solver and AI coach. Define your ranges and betting tree, solve locally, then ask why using the same evidence.

**[Download the Windows 11 x64 installer](https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.1/AskSolver-0.5.1-win-x64.exe)**

[Explore a precomputed study](https://tyrant-yun.github.io/AskSolver/en/sandbox/?case=bb77) · [Website](https://tyrant-yun.github.io/AskSolver/en/) · [Star on GitHub](https://github.com/tyRant-yun/AskSolver) · [简体中文](README.md)

[Stable release v0.5.1](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.5.1) · [SHA256.txt](https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.1/SHA256.txt) · [AGPL-3.0-or-later](LICENSE)

</div>

[![Actual study: select 77 on Q♠ 8♥ 4♦ and inspect six physical combinations in the strategy workbench](docs/media/v0.5/bb77-en.png)](docs/media/v0.5/bb77-en.png)

*Actual desktop capture from a pre-release 0.5.0 candidate, not a mockup.* [Case and original inputs](docs/examples/0.5-studies.md) · [48-second product film](https://tyrant-yun.github.io/AskSolver/en/#film) (recorded separately on 0.4.0 with supplementary 0.3.8 material).

## Why AskSolver?

A solver gives you bet frequencies and EV. A poker player often has a different question:

- **Why is this hand mixed?** Does the low-frequency large bet lose much, or are the two sizes nearly equivalent?
- **Why does changing a suit change the strategy?** What earlier actions brought those combinations to this node?
- **If I think my opponent calls too much or bluffs too little, should my response change?** Can I adjust that assumption, solve again and compare?

AskSolver connects those questions to inspectable, local solver results. Its numerical engine does not need an AI model: the solver computes; the coach queries, organizes explanations and helps design experiments. You can always return to the original strategy and check the answer yourself.

AskSolver is for **off-table study, review and research**, not real-time assistance during play. The browser experience uses fixed solutions; it needs no installation, account or API key, but it is not an arbitrary-spot online solver.

## Quick Start

### Without installing: explore a hand
[Open the precomputed 77 study](https://tyrant-yun.github.io/AskSolver/en/sandbox/?case=bb77), a 3-bet pot on Q♠ 8♥ 4♦. Select a hand, switch between physical suits, and follow the action line to the turn. The explanation is tied to the public, precomputed nodes. This lets you see how AskSolver reads a solution without pretending that a new solve or a live model is running in the browser.

### Study your own hand on Windows

1. Download the stable installer above. In your download folder, check its published SHA-256 in PowerShell:

   ```powershell
   Get-FileHash -Algorithm SHA256 .\AskSolver-0.5.1-win-x64.exe
   ```

   Compare the complete filename and digest with [SHA256.txt](https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.1/SHA256.txt) before running it. The EXE has no Windows publisher signature; the project's signed update tickets are a separate mechanism. Do not disable Windows security protections.
2. Open the desktop research workbench and create a study. Supply the board, pot, effective remaining stacks and position. Edit or import both ranges in Range Studio.
3. Specify the legal bet and raise menus and check resource preflight. Choose CPU or an applicable NVIDIA GPU Beta configuration. Solving and saving use the same input semantics.
4. Solve, save and open the study. Start with the strategy matrix and action line, then inspect a physical combo's EV, EQ, the opposing range and public-card branches.
5. For teaching, open the built-in assistant at the current node and configure your own model API. You can also connect Codex or Claude Code to the local research service. Manual solver tools do not require a model.

[Full quick-start guide](https://tyrant-yun.github.io/AskSolver/en/quick-start/) · [Installation, workspace and rollback](https://tyrant-yun.github.io/AskSolver/en/windows/) · [Known issues](https://tyrant-yun.github.io/AskSolver/en/known-issues/). DesktopV1 has its own workspace; retain older PolicyV1 installations and studies rather than migrating across channels automatically.

## Core Features

### 1. Range Studio: start with explicit modeling assumptions

- Edit both players' 13×13 range matrices and import weighted text ranges. Build adjustable linear or polarized ranges and organize attacking and defending assumptions by action-line scenario.
- Use percentile and weight adjustments to represent varying participation frequency, rather than only including or deleting an entire hand class.
- Check position, pot, stacks and range compatibility in the workbench before submitting a solve.

A range is a modeling input, not a read on an opponent's hidden cards or a single GTO preflop strategy for every position and stack depth. [Range Studio workflow and assumptions](docs/design/range-studio-workflow.md)

### 2. Local Solver: CPU and NVIDIA GPU Beta

| | CPU | GPU Beta |
| --- | --- | --- |
| Starting street | Heads-up flop, turn, river | Supported heads-up flop |
| Action tree | User-defined bet/raise menus | Supported menus and resource constraints |
| Compute | Local CPU | Local NVIDIA GPU |
| Policy archive | Unified policy storage for new solves | Unified policy storage for new solves |

GPU Beta is currently limited to supported rake-free, equal-effective-stack flop configurations. Resource budget and quality depend on the input, tree, hardware and actual solve. Unsupported capabilities should be rejected explicitly instead of silently removing actions. A multi-player preflop background is not a multiway postflop solution; AskSolver is currently a heads-up postflop solver.

### 3. Research Workbench: from whole ranges to physical combos

- Inspect 13×13 strategies, bet frequencies, combo weights, action-line reach, physical suits and blockers.
- Compare action EV, equity (EQ), strategic groups and opposing ranges; follow actual action and chance branches.
- Read the stored strategy first and evaluate EV/EQ at the selected node on demand. Keep unavailable values, unreachable combinations and true zero distinct.
- Reopen and inspect the same study later. A ready archive does not imply identical precision at every node.

These are not isolated charts. Start from a range's betting distribution, drill into a specific physical combo, then trace how it reached the current action line.

### 4. Node Lock: turn an opponent deviation into an experiment

Node Lock is more than editing the display of a frequency. Select the baseline node and describe the combinations and actions to constrain, preview the effect, then solve an applicable derived scenario. Compare the resulting strategy with the original and its assumptions.

It supports reconstructable river experiments and [budgeted CPU flop/turn windows](docs/examples/postflop-window-lock.md). It is not arbitrary full-tree GPU retraining, nor does it establish that a particular opponent actually deviates this way.

### 5. AI coach: ask why, then return to the evidence

[![A real solver node and research assistant shown together in the workbench](site/media/workbench.webp)](site/media/workbench.webp)

*Earlier-version public teaching archive, shown as read-only evidence replay, not a live model response.* [Original capture evidence](site/media/workbench-evidence.json). This river hand is different from the flop study at the top.

The built-in assistant reads the selected or authorized study and node, then follows the real path to inspect strategies, ranges, EV/EQ, blockers and earlier-street action evidence. It can both answer and help construct experiments:

| Your goal | How the assistant approaches it |
| --- | --- |
| Understand this decision | Query nodes, combos, ranges and action lines; compare action EV under the fixed strategy |
| Understand poker theory | Retrieve local structured theory cards according to intent; distinguish concepts from measured spot evidence |
| Define and solve a new spot | Preview the GameSpec and menus from your stated scenario, board and ranges; submit supported CPU solves with confirmation |
| Test an opponent deviation | Preview applicable Node Lock constraints and, with approval, compute a separate derived experiment |
| Check a conclusion | Tie evidence to a study, combo or action line and inspect it in the product; acknowledge when a result cannot be located |

Ask questions such as:

- How far apart are these two bets in EV? Does this hand need a mixed strategy?
- Which opposing hands reach this node, and which combinations were excluded by earlier actions?
- If I change a range or constrain an action, can we construct and compute a counterfactual?

The model helps ask and explain research questions, but must distinguish inputs, missing evidence and solver boundaries. Read, compute and strategy constraints have different permissions. The built-in assistant supports OpenAI, DeepSeek or a compatible tool-calling API. Responses depend on the provider and inputs; the capture is not a paid-model quality evaluation.

### 6. Practice: bring research back to your decisions

Use heads-up practice and specified-spot/range training, then review your own actions after the hand. Related studies can provide evidence for review. A different recommendation from the practice opponent alone does not establish a GTO error.

The practice opponent and the numerical solver have separate responsibilities. Solver-backed feedback requires matching evidence. The app offers three appearances over a shared layout and a Chinese/English interface. [Current capabilities and limitations](docs/current-status.md)

## How It Works

```mermaid
flowchart TD
  U["Researcher / hand review"] --> W["React / TypeScript workbench"]
  W --> R["Shared local research service"]
  A["Built-in AI coach"] --> R
  E["Codex / Claude Code"] --> T["Skill / CLI / MCP"]
  T --> R
  R --> G["GameSpec · ranges · action tree"]
  G --> S["Rust CPU / CUDA GPU"]
  S --> P["Complete policy archive"]
  P --> Q["Node queries · EV / EQ · action lines"]
  Q --> R
```

**One study and evidence service, multiple ways to use it.** The desktop UI, built-in agent and external agents share local research services rather than duplicating solver logic for AI. Go/CEF provides the standalone desktop and window, React/TypeScript provides the workbench, and the Rust CPU/CUDA core performs the numerical calculations.

**Save the strategy, not mandatory value planes for every node.** New production solves save the complete policy, then read or evaluate EV/EQ at selected nodes. Independent quality audits and older valued formats remain distinct from the new default writer. This separates evidence for calculation, persistence, storage and reading so that missing values do not masquerade as zeros. [Architecture](docs/architecture.md) · [Policy archive lifecycle](docs/design/policy-publication-lifecycle.md) · [Research API](docs/research-agent.md)

## Two Reproducible Studies

### Case A: should pocket sevens bet big?

[Explore the precomputed study](https://tyrant-yun.github.io/AskSolver/en/sandbox/?case=bb77). BB versus BTN in a 3-bet pot on Q♠ 8♥ 4♦, with 22.5 bb in the pot and 89 bb remaining.

| Measure | Result in this study |
| --- | ---: |
| BB range uses the small 5.63 bb bet | 40.17% |
| 7♠7♥ uses small bet | 92.42% |
| 7♠7♦ uses small bet | 77.11% |
| Small-bet EV with 7♠7♥ | 3.96685 bb |
| Large 16.88 bb bet EV with 7♠7♥ | 3.96203 bb |

Two physical combinations in the same hand class can have different blockers and weights. The two actions differ by about **0.00481 bb**; a less-used size isn't necessarily a serious error. These are fixed-policy point estimates for this solve, not a universal precision guarantee.

Follow **small bet → call → K♣**. The public report without specified hole cards contains 49 legal turn cards; fixing two cards changes that denominator. [Actual inputs, reproduction and stopping criteria](docs/examples/0.5-studies.md)

### Case B: what changes if the opponent folds 10 percentage points more?

[Open the precomputed river study](https://tyrant-yun.github.io/AskSolver/en/sandbox/?case=river-lock). On J♠ 7♦ 2♣ 9♥ 4♠, OOP bets 15 bb into 20 bb. Suppose IP folds **10 percentage points more**. Node Lock previews 160 affected combos and produces a derived study.

[![Actual Node Lock preview, derived study and result](docs/media/v0.5/river-lock.gif)](docs/media/v0.5/river-lock.gif)

| Measure | Baseline | With the lock |
| --- | ---: | ---: |
| IP fold, baseline reach weights | 45.433% | 55.433% target |
| IP fold, each solution's own reach weights | 45.433% | 53.529% observed |
| OOP bets 15 bb at the river root | 22.482% | 52.012% |

A target under original weights and a realized frequency under changed reach are different questions. The counterfactual only applies to the chosen ranges, stacks and tree; the derived study does not inherit the baseline's accuracy. [Rebuild the experiment and compare the two inputs](docs/examples/0.5-studies.md)

## Performance & Benchmarks: inspect the evidence, not just a number

We distinguish solving, policy writing, startup, first visible node and complete value evaluation. Measurements with different hardware, trees, ranges, error targets and timing boundaries cannot simply be compared.

| Public evidence | Result and scope |
| --- | --- |
| [77 study](docs/examples/0.5-studies.md) | Actual small tree from the 0.5.0 candidate: 395,892 nodes, 134,582,266 B archive |
| [Node Lock study](docs/examples/0.5-studies.md) | Baseline and derived river archives regenerated on the same candidate and independently compared byte for byte |
| [Actual Windows candidate startup](docs/examples/0.5-studies.md) | 6.146 s first launch, 1.617 s reopen; one observation each, not a controlled distribution |
| [Historical CUDA W4 comparison](https://tyrant-yun.github.io/AskSolver/en/study-gpu-benchmark/) | Fixed inputs and target: 121.36 → 106.09 s and 75.74 → 66.39 s on two development boards; not a stable-product performance guarantee |

The historical W4 test used synthetic ranges, a 0.1% root-pot half-NashConv target, independent CPU FP64 verification and a fresh process reading 100 root strategy rows. It illustrates reproducible methodology; it does not prove every wide tree fits in VRAM. See [performance research](https://tyrant-yun.github.io/AskSolver/en/performance/) and the [pinned W4 protocol and reproduction commands](https://github.com/tyRant-yun/AskSolver-Core/blob/0da8eb11242232ed79079d72a76e907e81355245/benchmarks/tts/w4/README.md). Run `verify.py` and `analyze.py` from that historical checkout to review the [published measurements](https://github.com/tyRant-yun/AskSolver-Core/blob/0da8eb11242232ed79079d72a76e907e81355245/benchmarks/tts/w4/results/measurements.json) offline, without retraining. The [archive index](https://github.com/tyRant-yun/AskSolver-Core/blob/0870f3256752e163b70c84626eb9506b5cdc9c17/docs/research/archive-0da8eb11.md) explains why the experiment scripts were retired from current main and how to recover them.

Check the two public example projections offline using `node docs/examples/check-0.5-studies.mjs` without retraining or calling a model. Numerical checks, file SHA-256 identity and independent convergence audits establish different things.

## Agent Integration: connect the agents you already use to the real solver

| Integration | How to start |
| --- | --- |
| Built-in AI | Open the assistant in the desktop workbench, select a model and configure your API key; manual solver tools remain available offline |
| Codex / Claude Code | Download the release-matched [AskSolver Research Skill](https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.1/asksolver-research-0.5.1.zip) and follow the [installation guide](https://github.com/tyRant-yun/AskSolver/blob/v0.5.1/INSTALL-AGENT.md) |
| Engineering integration | Use the shared local research service via CLI or MCP; begin with read-only access and verify the current study/node before permitting compute or constraints |

Start the conversation from your actual spot. For example:

> Read my currently selected node. Explain both ranges and action frequencies, then compare the EV of the small and large bet for this hand. If the actions are nearly equivalent, tell me how to interpret the mixed strategy. Do not change my ranges or start a new solve without permission.

The agent should select evidence queries, range comparisons, study previews or opponent-constraint tools based on the requested task, rather than inventing a board or uncomputed values. Your question and authorized study context may be sent to your chosen model provider. Local archive storage and manual solving do not require model APIs. [Research tools, permissions and evidence contract](docs/research-agent.md) · [Skill source](skills/asksolver-research/SKILL.md)

## Repositories & Documentation

| Repository | Responsibility |
| --- | --- |
| [AskSolver](https://github.com/tyRant-yun/AskSolver) | Desktop workbench, range and spot management, research service, AI harness, practice and distribution |
| [AskSolver-Core](https://github.com/tyRant-yun/AskSolver-Core) | Rust/CUDA solver, policy archive and numerical readers, correctness oracles and reproducible research |
| [AskSolver-Bot](https://github.com/tyRant-yun/AskSolver-Bot) | Practice opponents, strategy resources and offline evaluation; not a replacement for the numerical solver |

Start at the [documentation index](docs/README.md) for usage, architecture and research. Use the [source map](docs/source-map.md) to find implementations. [Release capabilities and evidence](docs/current-status.md) distinguishes stable functionality, Beta, experiments and plans.

## Contributing

We welcome reproducible issues, range and action-tree research, and improvements to numerical performance, interaction and AI toolchains. We value inspectable evidence and clear applicability over unsupported claims that a version is “faster” or “more accurate.”

- [Report an issue](https://github.com/tyRant-yun/AskSolver/issues/new/choose): include product version, hardware, starting street, input ranges/sizes and sanitized reproduction steps. Do not include confidential hands or API keys.
- [Contributing](CONTRIBUTING.md), [test-impact planning](docs/test-impact-plan.md), and [engineering postmortems](docs/postmortems/README.md): learn what changed, why, and how to validate it.
- [AGENTS.md](AGENTS.md): engineering and agent collaboration guidance; [license scope](LICENSE-SCOPE.md): first-party software and engineering documentation are AGPL-3.0-or-later, with third-party code, data and brand assets under their own terms.

If AskSolver helps your research, please [star the repository](https://github.com/tyRant-yun/AskSolver) and share reproducible feedback.
