# Riverline Windows 安装与更新

[安装与排错](https://tyrant-yun.github.io/riverline/windows/) · [第一次研究](https://tyrant-yun.github.io/riverline/quick-start/) · [English setup](#english-setup)

Windows 11 x64 · [v0.2.1 标准版 · 63.78 MB](https://github.com/tyRant-yun/riverline/releases/download/v0.2.1/Riverline-0.2.1-win-x64.exe) · [SHA256.txt](https://github.com/tyRant-yun/riverline/releases/download/v0.2.1/SHA256.txt)

已装 Microsoft Edge WebView2 运行时可选标准版。缺少运行时或需要离线安装，选 [完整离线版 · 358.45 MB](https://github.com/tyRant-yun/riverline/releases/download/v0.2.1/Riverline-0.2.1-win-x64-offline.exe)。本次升级请先关闭旧程序，手动下载 EXE。旧版读取新版 Standard 的兼容性尚未验证。

[让 AI 安装](https://github.com/tyRant-yun/riverline/blob/v0.2.1/INSTALL-AGENT.md) · [研究 Skill ZIP](https://github.com/tyRant-yun/riverline/releases/download/v0.2.1/riverline-research-0.2.1.zip)

1. 升级前导出重要研究。原 CpuS3Trial 工作区继续使用，其他独立目录不会自动迁移。
2. 在下载目录运行 `Get-FileHash .\Riverline-0.2.1-win-x64.exe -Algorithm SHA256`（离线版请替换为实际文件名），与 SHA256.txt 中同名文件逐位比对。EXE 未附 Windows 发布者签名。来源存疑或校验不符请停止运行，保留系统防护。
3. 启动 EXE。CPU 求解无需独立显卡，程序内置 Python。GPU Beta 需兼容的 NVIDIA 驱动。可离线计算、打开本地研究。
4. 在研究配置的「更多」中管理后续增量更新和回退。确认下载后从同一 EXE 启动。更新器核验签名，新版试启动失败会回到可用版本。没有匹配的增量时可下载完整包。

## English setup

[Windows guide](https://tyrant-yun.github.io/riverline/en/windows/) · [River tutorial](https://tyrant-yun.github.io/riverline/en/quick-start/)

[Agent setup](https://github.com/tyRant-yun/riverline/blob/v0.2.1/INSTALL-AGENT.md) · [Research skill ZIP](https://github.com/tyRant-yun/riverline/releases/download/v0.2.1/riverline-research-0.2.1.zip)

Export important studies and close the old app. For this version, download the EXE manually. Future versions can use signed delta updates. Use the standard EXE with WebView2 or the [offline EXE](https://github.com/tyRant-yun/riverline/releases/download/v0.2.1/Riverline-0.2.1-win-x64-offline.exe) to include its installer. Use the matching filename in PowerShell. Verify the hash with the command above and SHA256.txt. The executable has no Windows publisher signature. Keep system protections on and stop on a mismatch. Launch the same EXE after an in-app update. Local CPU solves and saved studies work offline. Older independent directories are not migrated automatically.
