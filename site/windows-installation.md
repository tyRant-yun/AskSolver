# AskSolver Windows 安装与更新

[安装与排错](https://tyrant-yun.github.io/AskSolver/windows/) · [第一次研究](https://tyrant-yun.github.io/AskSolver/quick-start/) · [English setup](#english-setup)

Windows 11 x64 · [v0.3.8 标准版 · 69.16 MB](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.8/AskSolver-0.3.8-win-x64.exe) · [SHA256.txt](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.8/SHA256.txt)

已装 Microsoft Edge WebView2 运行时可选标准版。缺少运行时或需要离线安装，选 [完整离线版 · 363.83 MB](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.8/AskSolver-0.3.8-win-x64-offline.exe)。匹配 v0.3.7 精确基线时，可在应用内使用此次签名差分升级；没有匹配基线时可下载完整包。下载完成后关闭程序，再启动原 EXE 生效。

[让 AI 安装](https://github.com/tyRant-yun/AskSolver/blob/v0.3.8/INSTALL-AGENT.md) · [研究 Skill ZIP](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.8/asksolver-research-0.3.8.zip)

1. 升级前导出重要研究。原 CpuS3Trial 工作区继续使用，其他独立目录不会自动迁移。
2. 在下载目录运行 `Get-FileHash .\AskSolver-0.3.8-win-x64.exe -Algorithm SHA256`（离线版请替换为实际文件名），与 SHA256.txt 中同名文件逐位比对。EXE 未附 Windows 发布者签名。来源存疑或校验不符请停止运行，保留系统防护。
3. 启动 EXE。CPU 求解无需独立显卡，程序内置 Python。GPU Beta 需兼容的 NVIDIA 驱动。可离线计算、打开本地研究。
4. 在研究配置的「更多」中管理后续增量更新和回退。确认下载后从同一 EXE 启动。更新器核验签名，新版试启动失败会回到可用版本。没有匹配的增量时可下载完整包。

## English setup

[Windows guide](https://tyrant-yun.github.io/AskSolver/en/windows/) · [River tutorial](https://tyrant-yun.github.io/AskSolver/en/quick-start/)

[Agent setup](https://github.com/tyRant-yun/AskSolver/blob/v0.3.8/INSTALL-AGENT.md) · [Research skill ZIP](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.8/asksolver-research-0.3.8.zip)

Export important studies and close the old app. An exact v0.3.7 baseline is eligible for the signed in-app delta; use the complete download when no baseline matches. Use the standard EXE with WebView2 or the [offline EXE](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.8/AskSolver-0.3.8-win-x64-offline.exe) to include its installer. Use the matching filename in PowerShell. Verify the hash with the command above and SHA256.txt. The executable has no Windows publisher signature. Keep system protections on and stop on a mismatch. Launch the same EXE after an in-app update. Local CPU solves and saved studies work offline. Older independent directories are not migrated automatically.

新版 GPU 原始策略 RLP 与构建绑定。请保留原文件；回退到 v0.3.3 前，在当前版本生成 Full 副本并确认可以重新打开、读取策略。如果校验报错或未完成，不要把该副本作为唯一备份。

GPU raw-policy RLP files are build-bound. Keep the original. Before rolling back to v0.3.3, create a Full copy with the current build, then reopen it and check that its strategy is readable. If verification fails or never finishes, do not rely on that copy as your only backup.
