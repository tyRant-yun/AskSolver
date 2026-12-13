# Riverline 换环境接续 | 2026-12-13

先确定：正式产品、公开 Solver、官网发行是三个不同仓库。不要用旧 Windows 签出覆盖 main，也不要把未验收实验当成正式能力。

| 仓库 | 起点 |
| --- | --- |
| [私有产品 Poker Coach](https://github.com/tyRant-yun/poker_coach) | main `b97f184c5c9bc35520a020d221375636fa08725a`（PR #12）。暖白珊瑚默认，旧配色可切回；三街浏览器验收已完成。 |
| [公开 Solver](https://github.com/tyRant-yun/riverline-solver) | main `2065cb196d8e1ed1653627a22572c5f05297a1d2`（PR #15，双尺度基线）。 |
| [官网发行仓](https://github.com/tyRant-yun/riverline-releases) | main `cf77848`，原公开导览依然保留；新片没有发布。 |

## 1. 解压后继续视频

原任务：`codex://threads/01a26eb1-5be8-72a0-a0d4-6e3c74fcf44c`。已交付约 11.6 秒的 A/B 小样（Serena、Uncle Fu）；全片未做完。接续文档在 `film/下一步制作清单.md`，其中 85 秒是候选分镜，不是已确认的成片时长。先核对开局求解、转牌筛选前后、河牌权益曲线和定位，然后再锁定分镜和录音。别把另一份解剪成刚求出来的结果。

PowerShell：
```powershell
cd film
npm.cmd ci
npm.cmd run proof
# 或先用 npm.cmd run studio 预览
```
包含小样所需的 PNG、已处理 WAV、TSX 和锁文件，复现现有小样无需 GPU 解库或 TTS。可选本机取景脚本保留在原工程；部分写死旧机器路径，不要原样跑，新机以最新产品 main 和浏览器 /build.json 调整。使用这个包里旧的画面做构图参考，正式网站需要用新主题重新取景。官网如仍链接旧 Preview 3，不能把新工作台画面描述为当前下载版；要么验证公开版本能复跑，要么标明新版预览。没有逐手 EV 的 GPU 存档不能拿来演示逐手 EV。

## 2. 继续 GPU 研究

原任务：`codex://threads/01a26b06-efaa-73b1-b52c-78771db3add4`。已发布的研究证据在 PR #15 的 `benchmarks/resident_two/`。后续 A1 停在预注册、FP32 重建与产品查询原型；**该轮尚未启动 GPU 训练，没有半宽通过结论**。半宽训练状态、紧凑产品存档和独立 worker 是三件不同的事。

- [研究分支](https://github.com/tyRant-yun/riverline-solver/tree/codex/gpu-reach-replay-1213) 远端 `66c87299083b56e212eda4e45f0b319a3c14f9f5`：先检出到新的 `solver-research` 目录，再把包里 `solver-research-overlay/benchmarks` 覆盖到新签出下的 `benchmarks`（仅补 18 个暂停时未提交的文本文件；不要覆盖有未保存修改的工作区）。先读 `benchmarks/resident_archive/PLAN.md` 和 `benchmarks/reach_replay/PLAN.zh-CN.md`。
- [独立 CUDA worker](https://github.com/tyRant-yun/riverline-solver/tree/codex/windows-cuda-worker) 远端 `5f607c8ac395f92c765003d02bb5747c076c3b79`，先用 `cuda/worker/README.md` 的公开夹具和 `plan`。真实双树训练、三街存档重开和只读查询会话已在 RTX 4070 SUPER 验证，但**还没有接进 Poker Coach 的新任务入口**。
- [原生建树/显存预检分支](https://github.com/tyRant-yun/riverline-solver/tree/core/resident-tree-preflight-20261213) 远端 `4638982730cf181c13875aa8cbd816f8914790be`。从 `docs/resident-state-plan.md` 开始；预检不是任意树的产品求解证明。

私有包 `02-GPU-private-inputs.zip` 解到同一个交接根目录。它包含已按原锁 SHA-256 核过的样本，以及 `solver-research/target/compact-v1/rb` 的重建缓存。旧研究脚本用用户主目录下的 `Riverline-GPU-Astra-20261212`；在新机把解压出的同名目录放到用户主目录，或为其建 junction。若目录已存在，先核对哈希，不要覆盖。旧 replay 的预检可用 `python -B benchmarks/reach_replay/pilot.py preflight --lab <输入目录>`。A1 读卡和布局入口见 `benchmarks/resident_archive/capture.py`，不要默认启动训练。到新显卡先复核驱动、显存和菜单身份；默认全显存常驻，显存不足明确拒绝，不暗中转 CPU 或阉割树。

## 3. 用正式工作台为新片重新录制

`03-Product-recording-study.zip` 是现有 GPU 只读 50 段三街存档。解压得到 `solutions/75-S-0-256-explore`。先从私有产品仓的 main 克隆、`npm.cmd ci`、按仓库 `docs/running.md` 安装本地规则环境；需要新端口和干净数据目录。不要把已有牌局锁或旧机器的 journal 搬来。运行产品前设 `RIVERLINE_SOLVER_LIBRARY_DIR` 为解压后的绝对 `solutions` 路径；在「打开研究」选 GPU · 8♥ 7♦ 2♣ · 三街双尺度。录制可沿 6.6 bb → 跟注 → Q♥ → 双过 → J♣。档案提供三街策略和河牌权益，不含逐手 EV。包仅内部用，不能进 GitHub、官网或媒体公网链接。

## 4. 交接后优先做什么

1. 视频从小样复现开始；正式产品最新默认已经换色。先做可复查的实际操作，不用无关进度条、假图、假数字。
2. Solver 工程先把 worker 的只读查询会话接成产品独立 profile，保留旧入口，明确 driver/显存拒绝和取消。先跑公开夹具和产品浏览器，不要求重复已有宽树训练。
3. 产品紧凑河牌档（分块、16 位策略，EV/EQ 打开自动在后台复算）仍只有方案。独立测压缩率、逐手策略和近无差异误差、首查/回看时间。资料缺失不补零，不用启动新的 GPU 训练来掩盖适配缺口。

本包不含凭据、用户手牌记录、node_modules、语音模型或未列出的训练输出。
