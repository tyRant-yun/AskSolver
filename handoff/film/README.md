# Riverline 中文演示 · 小样 01

[离线对听](out/Riverline-AB.html)　[一页分镜](out/Riverline-Storyboard.pdf)　[素材和验收记录](out/验收记录.md)

A 为 Serena，B 为 Uncle Fu。对听页可以播放、重播、静音和试听术语。按 A 或 B 在当前时间切换，空格播放或暂停。所有媒体已内嵌，可单独复制 HTML 到本机打开。单独 WAV 仅含人声，两个 MP4 都含轻提示音和画内字幕。全片节奏暂拟 58 秒，只有 24–35.6 秒这一段完成了渲染。

## 复现小样

工程自带正式产品 PNG 和已处理的逐句 WAV。复现渲染无需产品源码、私有解、语音模型或云端凭证。实测 Windows、Microsoft YaHei、Node 24.18.0、Remotion 4.0.549。解压后在工程目录运行下列命令。首次运行会下载锁定依赖和渲染器所需的浏览器。已有依赖时可直接运行最后一行。

```powershell
npm.cmd ci
npm.cmd run proof
```

只渲染一版可用 npm.cmd run a 或 npm.cmd run b。预览可用 npm.cmd run studio。脚本会覆盖 out 中同名的小样文件，使用测试渲染参数。公开发布前按项目主体核实 Remotion 授权。字体、浏览器、编码器不同会产生像素或音频编码差异。

- src/Proof.tsx 控制截图裁切、珊瑚色聚焦、点击、转场、画内字幕和混音。时间单位是 30 fps 的帧。两个 composition 在 src/index.tsx 中注册。
- make-captions.mjs 写入 src/cues.json 和两份 SRT。第 3 句按两位说话人的语速分别断句。独立字幕适用于无字幕版本，当前小样已烧录同稿。
- public/hu 是 GPU 解档的正式画面。public 根目录的牌局 PNG 属于另一份入门解，仅作分镜与后续 EV 镜头的依据。public/vo 包含两组对白及独立术语样本。
- voice.py 用本地 Qwen3-TTS 模型生成 lines.json 和 terms.json 中各句。模型放在 .work/Qwen。Python 3.11，qwen-tts 0.1.1、torch 和 torchaudio 2.8.0、transformers 4.57.3、NumPy、SoundFile。先后执行 python voice.py lines.json、python voice.py terms.json、python sound.py --new。语音生成有随机性，推荐直接使用工程内已验收的 WAV。sound.py 需要 Windows 版 Remotion 自带的 FFmpeg，效果音由脚本合成。
- story.mjs、check.mjs 和 capture*.mjs 是本机维护脚本，另需指定产品目录的 Playwright 1.65.0 和 Windows Chrome。分镜使用 node story.mjs 输出。node check.mjs 播放两个 MP4，写入播放记录及 .work 下的连续帧。
- 重新取景须有原机依赖。用指定产品仓在 .work/clean 检出验收记录中的 main 精确提交，在全新工作目录用 PowerShell 7 执行 ./prepare.ps1 clean，设置 $env:DPR='3' 后运行 node capture-starter.mjs 和 node capture.mjs。主线录制读用户给出的完整 native 目录，适配脚本和配套工具保留本机路径。重建入门解会生成新的随机标识，勿把新记录与本次混用。

[Remotion 官方 Agent Skills](https://www.remotion.dev/docs/agents/skills)　[Qwen 官方模型与预置声线](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice)
