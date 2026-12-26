# AskSolver Windows 安装与更新

[安装与排错](https://tyrant-yun.github.io/AskSolver/windows/) · [第一次研究](https://tyrant-yun.github.io/AskSolver/quick-start/) · [English setup](#english-setup)

Windows 11 x64 · [v0.3.9 标准版 · 69.31 MB](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.9/AskSolver-0.3.9-win-x64.exe) · [SHA256.txt](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.9/SHA256.txt)

已装 Microsoft Edge WebView2 运行时可选标准版。缺少运行时或需要离线安装，选 [完整离线版 · 363.98 MB](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.9/AskSolver-0.3.9-win-x64-offline.exe)。请手动下载 EXE。v0.3.9 启用独立工作区，不向旧版本提供增量更新。

[让 AI 安装](https://github.com/tyRant-yun/AskSolver/blob/v0.3.9/INSTALL-AGENT.md) · [研究 Skill ZIP](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.9/asksolver-research-0.3.9.zip)

1. 研究保存在 %LOCALAPPDATA%\AskSolver\PolicyV1。旧工作区保留，数据不会自动迁移。
2. 在下载目录运行 `Get-FileHash .\AskSolver-0.3.9-win-x64.exe -Algorithm SHA256`（离线版请替换为实际文件名），与 SHA256.txt 中同名文件逐位比对。EXE 未附 Windows 发布者签名。来源存疑或校验不符请停止运行，保留系统防护。
3. 启动 EXE。CPU 求解无需独立显卡，程序内置 Python。GPU Beta 需兼容的 NVIDIA 驱动。可离线计算、打开本地研究。
4. 本次未完成全套 Windows 安装验收。两个安装包都需要 WebView2，离线版附带运行时安装器。 打开研究后确认存档与求解质量。

## English setup

[Windows guide](https://tyrant-yun.github.io/AskSolver/en/windows/) · [River tutorial](https://tyrant-yun.github.io/AskSolver/en/quick-start/)

[Agent setup](https://github.com/tyRant-yun/AskSolver/blob/v0.3.9/INSTALL-AGENT.md) · [Research skill ZIP](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.9/asksolver-research-0.3.9.zip)

[Standard EXE](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.9/AskSolver-0.3.9-win-x64.exe) · [Offline EXE](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.9/AskSolver-0.3.9-win-x64-offline.exe) · [SHA256.txt](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.9/SHA256.txt)

Please download the EXE manually. This release uses a separate workspace. Earlier versions cannot receive v0.3.9 through delta updates. Studies use %LOCALAPPDATA%\AskSolver\PolicyV1. Older workspaces stay in place without automatic migration. Full Windows installation testing was not completed. Both editions require WebView2. The offline EXE includes the runtime installer. Compare the downloaded file with its SHA-256 entry before opening it. The EXEs have no Windows publisher signature.
