# Riverline Windows 安装与排错

[返回官网](https://tyrant-yun.github.io/riverline/) · [首次研究](quick-start.md) · [Preview 4 发布说明](https://github.com/tyRant-yun/riverline/releases/tag/v0.1.0-preview.4) · [English setup](#english-setup)

## 校验并启动

1. 在 Windows 11 x64 下载 [完整预览包](https://github.com/tyRant-yun/riverline/releases/download/v0.1.0-preview.4/Riverline-Windows-x64-GPU-Beta.zip) 和 [SHA256.txt](https://github.com/tyRant-yun/riverline/releases/download/v0.1.0-preview.4/SHA256.txt)。ZIP 共 335,602,589 字节。GitHub 自动提供的 Source code 是源码。
2. 在下载目录打开 PowerShell，执行 `Get-FileHash .\Riverline-Windows-x64-GPU-Beta.zip -Algorithm SHA256`。将完整哈希与 SHA256.txt 对照。
3. 全部解压到新目录。在解压目录执行 `Get-FileHash .\Riverline-Win64-ReleaseCandidate.exe -Algorithm SHA256`，与包内的 `EXE.sha256` 对照。任一校验不一致，请停止并从发布页重新下载。
4. 确认来源与文件后启动 `Riverline-Win64-ReleaseCandidate.exe`。首次启动可能需要准备 WebView2。这个文件名属于 Preview 4 的公开压缩包。该预览版未签名，Windows 可能提示未知发布者。保留系统安全设置，有疑问请停止。
5. 在研究工作台打开随附的入门解库。想自己计算时请看[河牌小例与官网案例的输入](quick-start.md)。官网演示使用较新的工作台，部分菜单、报告与下载版不同。

## 常见问题

- **没有 Python 或 NVIDIA 显卡。** 默认 CPU 求解不需要 GPU 环境。参与求解的组合数、下注树和预算都会影响资源需求，先从小例开始。
- **GPU 试算不可用。** 仅限两人、无抽水、等有效筹码的翻牌起点。需要支持 CUDA 和 NVML 的 NVIDIA 驱动，以及 Windows 注册的 64 位 CPython 3.11–3.14，解释器应由 Python Software Foundation 签名。仅配置 PATH 可能无效。包内不附驱动和 Python，无需单独安装 CUDA Toolkit。
- **显存预检未通过。** GPU 任务会停止。可另选 CPU 路径。GPU Beta 主要展示策略和范围，不提供完整 EV 和权益报告。默认 FP32。可选河牌均策半宽仅用于 1–256 轮，影响显存中的河牌平均策略，不缩减存档。
- **输入检查通过仍无法计算或查看节点。** 预检和实际查询有不同的资源限制。保留原始研究，在副本中简化行动树后重新求解。问题持续时请[反馈复现步骤](https://github.com/tyRant-yun/riverline/issues/new?template=bug.yml)，隐去本机路径和私人牌谱。

## English setup

[Homepage](https://tyrant-yun.github.io/riverline/en/) · [First study](quick-start.md#english-quick-start)

1. Download the [Windows 11 x64 ZIP](https://github.com/tyRant-yun/riverline/releases/download/v0.1.0-preview.4/Riverline-Windows-x64-GPU-Beta.zip) and [SHA256.txt](https://github.com/tyRant-yun/riverline/releases/download/v0.1.0-preview.4/SHA256.txt). Skip the generated source archives.
2. In PowerShell, run `Get-FileHash .\Riverline-Windows-x64-GPU-Beta.zip -Algorithm SHA256` in the download folder. Compare it with SHA256.txt. Extract everything to a new folder. In that folder run `Get-FileHash .\Riverline-Win64-ReleaseCandidate.exe -Algorithm SHA256` and compare the result with EXE.sha256. If either hash differs, stop.
3. Start `Riverline-Win64-ReleaseCandidate.exe`. First launch may prepare WebView2. This preview is unsigned. Check the source and both hashes if Windows warns about an unknown publisher. Keep system protections enabled.
4. Open the bundled starter study. The website shows a newer workbench. Menus and available reports may differ.

The default CPU solver needs no extra Python installation. GPU Beta supports heads-up, no-rake flop starts with equal effective stacks. It requires an NVIDIA driver with CUDA/NVML and registered 64-bit CPython 3.11–3.14 signed by the Python Software Foundation. Neither is bundled. You do not need the CUDA Toolkit. If the VRAM check fails, select the CPU path separately. GPU Beta provides strategy and range views without the full EV and equity reports.

[Archived CPU preview](https://github.com/tyRant-yun/riverline-releases/releases/tag/v0.1.0-preview.3)
