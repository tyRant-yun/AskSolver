# Riverline release archive

Previous packages and their original checksums stay here. Find current releases and the workbench source at [Poker Coach](https://github.com/tyRant-yun/poker_coach).

Riverline is a Windows x64 study workbench for **heads-up no-limit Texas Hold’em (HU NLHE)**. Build a postflop action tree, solve it locally on the CPU, inspect hand-level action frequencies, equity and EV, and save the result for later. A virtual-chip practice table lets you send the postflop action from a completed hand into a study.

**Archived Windows download:** [v0.1.0-preview.3 ZIP](https://github.com/tyRant-yun/riverline-releases/releases/download/v0.1.0-preview.3/Riverline-v0.1.0-preview.3-Windows-x64.zip) · [Release notes and SHA-256](https://github.com/tyRant-yun/riverline-releases/releases/tag/v0.1.0-preview.3). Windows 11 x64 · Unsigned. Extract before running. Includes a quick start, two sample ranges, and a built-in solved study.

[Official English site](https://tyrant-yun.github.io/poker_coach/en/) · [Preview 4 · GPU Beta](https://github.com/tyRant-yun/poker_coach/releases/tag/v0.1.0-preview.4) · [Chinese README](README.md) · [First river study](docs/quick-start.md#english-quick-start) · [Report an issue](https://github.com/tyRant-yun/poker_coach/issues/new/choose)

## What belongs here

- **Download and feedback:** [Releases](https://github.com/tyRant-yun/riverline-releases/releases) · [Report a problem](https://github.com/tyRant-yun/poker_coach/issues/new/choose)
- **Learn with an example:** [Quick start](docs/quick-start.md#english-quick-start) · [Windows setup and troubleshooting](docs/windows-installation.md)
- **Research and reproduction:** [Riverline Solver](https://github.com/tyRant-yun/riverline-solver) hosts the separate solver engine and its experiments, not the Windows workbench source.
- **Historical releases:** The [archived RC3 instructions](archive/rc3/windows-installation.md) do not apply to the current preview.

The automatically generated **Source code (zip / tar.gz)** archives contain the site, documentation and examples at the release tag. They are not Windows installers and do not contain the workbench or solver source.

## Your first solve

Use the starter river template if available, or follow the [manual example](docs/quick-start.md#english-quick-start). The board, stack, ranges and one half-pot bet are enough to reproduce the study without a strategy database. After preflight, solve; select the 1 bb bet to inspect the IP response. Save the study if you want to reopen the native result without solving again.

![Example local HU poker solver study with action tree, strategy matrix and per-combination values](docs/media/river-workbench-preview3.png)

The first candidate is CPU-first and does not require CUDA, a separate Node.js or Python installation, or an account. It does not ship multiway solving, third-party charts or paid ranges. More details are in the [Windows installation and troubleshooting guide](docs/windows-installation.md) and [solver repository](https://github.com/tyRant-yun/riverline-solver).
