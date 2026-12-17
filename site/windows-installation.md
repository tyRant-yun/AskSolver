# Riverline Windows 安装

[返回官网](https://tyrant-yun.github.io/poker_coach/) · [入门示例](quick-start.md) · [发布说明](https://github.com/tyRant-yun/riverline-releases/releases/tag/v0.1.0-preview.3)

1. 下载 [Windows x64 ZIP](https://github.com/tyRant-yun/riverline-releases/releases/download/v0.1.0-preview.3/Riverline-v0.1.0-preview.3-Windows-x64.zip) 和[发布页](https://github.com/tyRant-yun/riverline-releases/releases/tag/v0.1.0-preview.3)上的 `SHA256.txt`。不要下载 GitHub 自动生成的 **Source code**。
2. 在 PowerShell 运行 `Get-FileHash .\Riverline-v0.1.0-preview.3-Windows-x64.zip -Algorithm SHA256`，与 `SHA256.txt` 比对。不一致就不要运行。
3. 完整解压后双击 `Riverline-Win64-ReleaseCandidate.exe`。这版为未签名预览，Windows 可能提示未知发布者。无需另装 Solver、Python 或 CUDA。
4. 在研究工作台点「打开入门解库」，直接浏览已解结果。要自己求解，可复制 `basic-ranges.txt` 里的两套原创教学范围。

## English setup

Download the [Windows x64 ZIP](https://github.com/tyRant-yun/riverline-releases/releases/download/v0.1.0-preview.3/Riverline-v0.1.0-preview.3-Windows-x64.zip) and `SHA256.txt` from the [release page](https://github.com/tyRant-yun/riverline-releases/releases/tag/v0.1.0-preview.3). Check the ZIP with PowerShell's `Get-FileHash -Algorithm SHA256`, extract it, and run `Riverline-Win64-ReleaseCandidate.exe`. This preview is unsigned; verify the source and hash before running. Use **Open Starter Study** (打开入门解库) to open the bundled solved flop-to-river example.
