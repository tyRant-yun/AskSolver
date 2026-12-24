# 桌面求解器升级

## 固定版本

Compact CPU 的原生构建与运行时握手共用 `contracts/solver/compact-worker.json`。
GPU worker 和读取其物理策略的 Study 模块共用 `contracts/solver/resident-worker.json`。
两份文件可以独立升级。旧模板和独立 CPU 仍按 `components.lock.json` 的来源构建。

下面的只读示例使用当前 GPU 合同中的完整 Git 提交号。升级时将 `$revision` 换成候选提交，核对输出和 Study 指纹后才加 `--write` 写入合同。

```powershell
$revision = (Get-Content contracts/solver/resident-worker.json -Raw | ConvertFrom-Json).mainlineWorkerSource
node desktop/pin-resident.mjs ../riverline-solver $revision
```

脚本从提交读取源码，不读取工作树里的构建结果。检查版本差异后再提交。
使用合并提交或 squash 后，需确保选定的提交在全新克隆中可获取。

## 协议边界

桌面新研究共享 `contracts/solver/game-spec.ts` 的 100 cbb（1 bb）最低下注，CPU 与 GPU 从同一份物理牌范围、底池、后手和街菜单编译输入；小于最低下注或加注增量的尺度由真实引擎过滤，不改写为其他金额。未计算的旧草稿按新研究规则重新预检；已保存的研究按原档读取，GPU 原档重算使用其冻结的输入，不做最低下注迁移。

当前规则仍不同：Compact CPU `nlhe-explicit-menu/1` 只根据显式菜单和加注上限建树，Resident GPU `nlhe-resident-spr-jam/1` 在跟平后 SPR ≤ 1.5 时额外加入全下，并不接受显式 jam 加注菜单。因此仅下注菜单相同不能证明同树、同一 GTO 问题或性能可比。统一全下语义前应核对实际合法行动拓扑，禁止把旧档改写为新 profile。

最小动作生成复核（直接使用固定源码中的目标金额函数，无训练）：底池 3 bb 的 20% 在旧 CPU 输入中产生 60 cbb 的下注，GPU 不生成该动作；统一最小额后两者均不生成。底池 4 bb 的 25% 两者均生成 100 cbb；面对 100 cbb 下注时，1.5x 与 2x 菜单只产生合法的 200 cbb 加注。剩余规约差异必须保留：4 bb 底池、6 bb 后手、菜单为空时 CPU 不下注，GPU 仍生成 600 cbb 全下（边界 SPR = 1.5）。这些是动作合同结果，不是精度或性能 benchmark。

- 多尺度 CPU 使用 `compact-study/2`，从当前公共牌所在街直接起算，按顺序只提交剩余街的菜单。河牌单线程。固定金额和自定义行动路径保留已有语义与入口。
- 桌面桥接调用同版本 `candidate.run`，由 Solver 完成预检和存档。默认快速保存，独立复核需要显式选择。CPU 默认精简，翻牌使用 S3 physical-2，转牌和河牌使用无损 current-1。档位体积目标仅供参考，仍检查实际内存、磁盘和研究库配额。

- `resident-worker-pin.ts` 维护运行模块清单。构建按提交枚举 PTX，并对照 Solver 自己的 `build_hash()`。新增 Python 运行模块时更新共享清单。
- `runtime/engines/resident-adapter.ts` 定义启动方式、布局参数和回执校验。Solver 选择适用的计算路径。工作台只接收策略、进度和研究数据。
- 预检和求解传入同一组布局参数。压缩训练表、完整物理策略和可选研究档案分别计量。GPU 的 EV 查询仍逐手对照原始策略，使用 S3 Full 保留精度。计算本身不生成这份附加档案。
- 需要同时试用两个引擎时，给 `desktop/prepare-trial.ps1` 传入 `-ResidentSolverSource` 和本地 Solver 路径。不传该参数仍可单独准备 CPU 试用。更换 GPU 版本时使用新暂存目录。

## 最小复现

遵守仓库实验规则。只有既有证据无法覆盖接口变化时才启动对应验证。
CPU 可以使用 `python -B -m unittest study.test_candidate_pipe` 核查提前退出。
GPU 接口验证可取 Solver 的 `test_resident_layout.fixture()`，在独占临时目录暂存 worker 和 Study。
使用产品的 `residentApi`，1 GiB 显存预算、60 秒、DCFR 两轮，按顺序调用
`plan → solve → evaluate → study`。检查预检布局与训练回执一致、重开根节点
`evaluationState` 为 `ready`。关闭会话并删除临时目录，核对所在卷可用空间。
两轮样本只验通信和存取，不能用于判断收敛或性能。

### GPU Full 保存生命周期升级（db2578c）

本次 GPU pin 从 \`8f44632dae53421863331472e1a8fb7697e058ce\` 更新到 \`db2578cd7e7099f8f2b9adb4107c481325fe68c8\`。核对 Core 两提交的 \`cuda/worker/\` diff：仅 \`PROTOCOL.md\` 和 \`worker.py\` 改变；\`worker.py\` 的变化是独立保存/恢复期限、保存候选和错误回执。建树 \`game.py\`（Git blob \`864f9d9ed1e195a3ee077e78c4b50d1aa4b07088\`）、\`training.py\`、\`resident_layout.py\` 和 \`reader.py\` 的 Git blob 完全一致，因而此前验证的 \`nlhe-resident-spr-jam/1\` 规则可以迁移到新 pin，但仍不可与 Compact CPU 的显式菜单规则混同。

训练期限独立于默认 600 秒的保存期限和 600 秒的失败恢复期限。已验证的完成候选先登记待恢复记录，恢复时通过产品读回器复核输入、归档身份和物理质量后再发布；仅恢复冻结策略时不得显示为 Full。精度目标未达到的有效 Full 仍可保存为迭代上限结果，实际达标标志为 false。此前未产生有效恢复回执的旧失败作业不能由新代码凭空重建。
