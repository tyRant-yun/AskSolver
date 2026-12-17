# Riverline Windows 安装

[返回官网](https://tyrant-yun.github.io/poker_coach/) · [入门示例](quick-start.md) · [发布说明](https://github.com/tyRant-yun/poker_coach/releases/tag/v0.1.0-preview.4)

1. 下载 [Windows x64 ZIP](https://github.com/tyRant-yun/poker_coach/releases/download/v0.1.0-preview.4/Riverline-Windows-x64-GPU-Beta.zip) 和[发布页](https://github.com/tyRant-yun/poker_coach/releases/tag/v0.1.0-preview.4)上的 `SHA256.txt`。不要下载 GitHub 自动生成的 **Source code**。
2. 在 PowerShell 运行 `Get-FileHash .\Riverline-Windows-x64-GPU-Beta.zip -Algorithm SHA256`，与 `SHA256.txt` 比对。不一致就不要运行。
3. 完整解压后双击 `Riverline-Win64-ReleaseCandidate.exe`。这版为未签名预览，Windows 可能提示未知发布者。默认 CPU 路径不需另装 Python。
4. 在研究工作台点「打开入门解库」，直接浏览已解结果。要自己求解，可复制 `basic-ranges.txt` 里的两套原创教学范围。

## English setup

Download the [Windows x64 ZIP](https://github.com/tyRant-yun/poker_coach/releases/download/v0.1.0-preview.4/Riverline-Windows-x64-GPU-Beta.zip) and `SHA256.txt` from the [release page](https://github.com/tyRant-yun/poker_coach/releases/tag/v0.1.0-preview.4). Check the ZIP with PowerShell's `Get-FileHash -Algorithm SHA256`, extract it, and run `Riverline-Win64-ReleaseCandidate.exe`. This preview is unsigned; verify the source and hash before running. Use **Open Starter Study** (打开入门解库) to open the bundled solved flop-to-river example.

## GPU Beta（可选）

- 仅用于**两人翻牌起点**的 GPU 试算，不是多人翻后求解，不替代标准 CPU 流程。
- 需要支持 CUDA/NVML 的 Windows NVIDIA 驱动，以及 Windows 已注册且解释器有 Python Software Foundation 签名的 **64 位 CPython 3.11–3.14**。包内不提供 Python、显卡驱动或 CUDA Toolkit，也不要求单独装 CUDA Toolkit。
- 在研究工作台打开翻牌局面，选择「GPU 试算」。先预检显存；缺驱动、解释器或显存不足时不启动 GPU 任务，不会悄悄改用 CPU。
- 「河牌均策半宽」默认关闭。开启后仅压缩 GPU 上的河牌平均策略状态，不压缩存档，不改变其他街的数值精度；该模式限定 1–256 轮。

## Optional GPU Beta

GPU Trial starts from a **heads-up flop**, not a multiway postflop pot. It needs a Windows NVIDIA driver with CUDA/NVML and registered **64-bit CPython 3.11–3.14** with a Python Software Foundation-signed interpreter. Python, the NVIDIA driver and the CUDA Toolkit are not bundled; the toolkit need not be installed separately. Open a flop in Study and choose GPU Trial. Preflight checks available GPU memory; a refused GPU request does not silently fall back to CPU. CPU mode remains available separately.

River average-strategy half width is off by default. It reduces only the GPU river average-strategy state, not the saved archive or precision elsewhere. This mode uses 1–256 rounds.

[旧 CPU 预览下载 / Archived CPU preview](https://github.com/tyRant-yun/riverline-releases/releases/tag/v0.1.0-preview.3)
