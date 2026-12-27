# AskSolver Windows 安装与校验

**[v0.5.0 · Windows 11 x64](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.5.0)** · 2026-12-27 UTC

Windows 11 x64 使用一个独立 EXE，内含 CEF，无需另装 WebView2、浏览器或 CPython。

[独立安装包](https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.0/AskSolver-0.5.0-win-x64.exe) · [研究 Skill](https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.0/asksolver-research-0.5.0.zip) · [SHA256.txt](https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.0/SHA256.txt)

使用前，在下载目录用 PowerShell 计算所选文件的 SHA-256，与本版清单的同名条目比对。Skill 仅供需要 Agent 接入的用户选装。

```powershell
Get-FileHash -Algorithm SHA256 .\AskSolver-0.5.0-win-x64.exe
Get-FileHash -Algorithm SHA256 .\asksolver-research-0.5.0.zip
```

EXE 未附 Windows 发布者签名。两份票据分别用于校验安装包和更新包。请保留系统防护，来源存疑或哈希不符时停止安装。

首次安装请下载 EXE。v0.4.0 DesktopV1 首次升级到 v0.5.0 请使用完整更新包；v0.5.0 更新器新增签名增量支持。本版附有经验证的 v0.4.0 基线差分包，不代表旧客户端可以自动使用。旧 PolicyV1 不会自动升级到 DesktopV1；保留工作区与研究文件，数据不会自动迁移。

运行校验过的安装包。以后从下方路径打开工作台，研究保存在同目录的 data 文件夹。

`%LOCALAPPDATA%\AskSolver\DesktopV1\AskSolver.exe`

[安装与校验](https://tyrant-yun.github.io/AskSolver/windows/) · [让 Agent 安装](https://github.com/tyRant-yun/AskSolver/blob/v0.5.0/INSTALL-AGENT.md)

> 请按 https://github.com/tyRant-yun/AskSolver/blob/v0.5.0/INSTALL-AGENT.md 在这台 Windows 电脑安装并启动 AskSolver 和当前 Agent 的研究技能，校验文件，等我亲自开启只读权限后检查连接。

**[v0.3.9 已撤回](https://tyrant-yun.github.io/AskSolver/known-issues/)**  v0.3.9 使用统一策略存档时，GPU 求解可能在测量显存前就失败。仅凭这个错误无法判断显存是否不足，也不能认定所有存档都已损坏。 请保留原安装目录、研究文件和工作区。不要删除、迁移或用旧版本覆盖 PolicyV1。

## English setup

**[v0.5.0 · Windows 11 x64](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.5.0)** · 2026-12-27 UTC

One standalone EXE for Windows 11 x64 includes CEF. No separate WebView2, browser or CPython installation is required.

[Standalone installer](https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.0/AskSolver-0.5.0-win-x64.exe) · [Research skill](https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.0/asksolver-research-0.5.0.zip) · [SHA256.txt](https://github.com/tyRant-yun/AskSolver/releases/download/v0.5.0/SHA256.txt)

In the download folder, use PowerShell to compare each SHA-256 with the matching entry in this release’s list. The skill is optional for agent access.

```powershell
Get-FileHash -Algorithm SHA256 .\AskSolver-0.5.0-win-x64.exe
Get-FileHash -Algorithm SHA256 .\asksolver-research-0.5.0.zip
```

The EXE has no Windows publisher signature. Separate tickets verify the installer and the update package. Keep Windows protections enabled. Stop if the source is uncertain or a hash differs.

For a first installation, download the EXE. DesktopV1 v0.4.0 clients must use the full update for their first upgrade to v0.5.0. The v0.5.0 updater adds signed delta support. This release includes a verified delta from v0.4.0, but that does not mean the old client can apply it automatically. Older PolicyV1 versions do not upgrade to DesktopV1 automatically; keep your workspaces and studies. Data is not migrated automatically.

Run the verified installer. Reopen the workbench from the path below. Studies are stored in the adjacent data folder.

`%LOCALAPPDATA%\AskSolver\DesktopV1\AskSolver.exe`

[Installation guide](https://tyrant-yun.github.io/AskSolver/en/windows/) · [Agent setup](https://github.com/tyRant-yun/AskSolver/blob/v0.5.0/INSTALL-AGENT.md)

> Follow https://github.com/tyRant-yun/AskSolver/blob/v0.5.0/INSTALL-AGENT.md to install AskSolver and its research skill for this agent on my Windows PC. Verify the files, start the app and wait for me to grant read-only access before testing.

**[v0.3.9 withdrawn](https://tyrant-yun.github.io/AskSolver/en/known-issues/)**  In v0.3.9, GPU solves using the unified strategy archive can fail before video memory is measured. This error alone does not establish a VRAM shortage or damage to all saved studies. Keep your installation, studies and workspace in place. Do not delete, migrate or overwrite PolicyV1 with an older version.
