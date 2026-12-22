# Riverline

Study heads-up Texas Hold’em postflop decisions on Windows. Define both ranges and a betting tree, compare combo EV and equity across bet sizes, and revisit saved studies offline.

[Website](https://tyrant-yun.github.io/riverline/en/) · [简体中文](README.md) · [River tutorial](https://tyrant-yun.github.io/riverline/en/quick-start/) · [Report an issue](https://github.com/tyRant-yun/riverline/issues/new/choose)

## Windows download

**[Download v0.1.0 EXE](https://github.com/tyRant-yun/riverline/releases/download/v0.1.0/Riverline-0.1.0-win-x64.exe)** · Windows 11 x64 · 358 MB · [SHA256.txt](https://github.com/tyRant-yun/riverline/releases/download/v0.1.0/SHA256.txt) · [Installation and rollback](https://tyrant-yun.github.io/riverline/en/windows/)

For a first install or a move from Preview, back up existing studies and verify the full EXE. It has no Windows publisher signature. Keep Windows security protections on. The desktop updater verifies signed updates and handles the ZIP and `.ticket` automatically. CPU solves run locally. GPU Beta requires a compatible NVIDIA GPU and driver.

[Release notes](https://github.com/tyRant-yun/riverline/releases/tag/v0.1.0) · [All releases](https://github.com/tyRant-yun/riverline/releases) · [Historical checksums](docs/site-release.md)

## Development

This repository maintains the Windows application, local study library, [website](site/), public downloads and desktop updates. The [component lock](components.lock.json) pins [Solver](https://github.com/tyRant-yun/riverline-solver) and [Bot](https://github.com/tyRant-yun/riverline-bot) integration. See the [local setup](docs/running.md) and [release checks](docs/product-release-baseline.md). The application interface is primarily in Chinese.

For off-table study and practice only.
