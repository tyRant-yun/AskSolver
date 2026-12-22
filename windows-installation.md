# Riverline Windows 安装与更新

[安装与排错](https://tyrant-yun.github.io/riverline/windows/) · [第一次研究](https://tyrant-yun.github.io/riverline/quick-start/) · [English setup](#english-setup)

Windows 11 x64 · [下载 v0.1.0 完整 EXE](https://github.com/tyRant-yun/riverline/releases/download/v0.1.0/Riverline-0.1.0-win-x64.exe) · [SHA256.txt](https://github.com/tyRant-yun/riverline/releases/download/v0.1.0/SHA256.txt)

1. 升级前导出重要研究。原 CpuS3Trial 工作区继续使用，其他独立目录不会自动迁移。
2. 在下载目录运行 `Get-FileHash .\Riverline-0.1.0-win-x64.exe -Algorithm SHA256`，与 SHA256.txt 中同名文件逐位比对。EXE 未附 Windows 发布者签名。来源存疑或校验不符请停止运行，保留系统防护。
3. 启动 EXE。CPU 求解无需独立显卡，程序内置 Python。GPU Beta 需兼容的 NVIDIA 驱动。可离线计算、打开本地研究。
4. 在研究配置的「更多」中管理更新和回退。确认下载后从同一 EXE 启动。更新器核验签名，新版试启动失败会回到可用版本。ZIP 和 .ticket 仅供更新器使用。

## English setup

[Windows guide](https://tyrant-yun.github.io/riverline/en/windows/) · [River tutorial](https://tyrant-yun.github.io/riverline/en/quick-start/)

Export studies before upgrading. Download the full EXE for Windows x64. Verify the hash with the command above and SHA256.txt. The executable has no Windows publisher signature. Keep system protections on and stop on a mismatch. Launch the same EXE after an in-app update. Local CPU solves and saved studies work offline. Older independent directories are not migrated automatically.
