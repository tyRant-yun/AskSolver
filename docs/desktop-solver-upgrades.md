# 桌面求解器升级

## 固定版本

Compact CPU 可执行文件的源码版本固定在 `contracts/solver/compact-worker.json`。
GPU worker、Study 运行时和 Compact 内的共享读档模块固定在 `contracts/solver/resident-worker.json`。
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

当前规则仍不同：Compact CPU `nlhe-explicit-menu/1` 只根据显式菜单和加注上限建树，Resident GPU `nlhe-resident-spr-jam/1` 在跟平后 SPR ≤ 1.5 时额外加入全下，且可在指定街和席位为首注、加注独立启用 `jam-any`。该选项代表每个合法层都可全下；worker 冻结成 `jam`，显式全下不受普通加注次数上限限制。没有「仅第 N 次全下」的 worker 协议，产品拒绝把 `@N:jam` 按此用途静默转成任意层。CPU 不接受 `jam-any`。因此仅下注菜单相同不能证明同树、同一 GTO 问题或性能可比。统一全下语义前应核对实际合法行动拓扑，禁止把旧档改写为新 profile。

最小动作生成复核（直接使用固定源码中的目标金额函数，无训练）：底池 3 bb 的 20% 在旧 CPU 输入中产生 60 cbb 的下注，GPU 不生成该动作；统一最小额后两者均不生成。底池 4 bb 的 25% 两者均生成 100 cbb；面对 100 cbb 下注时，1.5x 与 2x 菜单只产生合法的 200 cbb 加注。剩余规约差异必须保留：4 bb 底池、6 bb 后手、菜单为空时 CPU 不下注，GPU 仍生成 600 cbb 全下（边界 SPR = 1.5）。这些是动作合同结果，不是精度或性能 benchmark。

- 多尺度 CPU 使用 `compact-study/2`，从当前公共牌所在街直接起算，按顺序只提交剩余街的菜单。河牌单线程。固定金额和自定义行动路径保留已有语义与入口。
- 桌面桥接调用同版本 `candidate.run`，由 Solver 完成预检和存档。默认快速保存，独立复核需要显式选择。CPU 默认精简，翻牌使用 S3 physical-2，转牌和河牌使用无损 current-1。档位体积目标仅供参考，仍检查实际内存、磁盘和研究库配额。

- `resident-worker-pin.ts` 维护运行模块清单。构建按提交枚举 PTX，并对照 Solver 自己的 `build_hash()`。新增 Python 运行模块时更新共享清单。
- `runtime/engines/resident-adapter.ts` 定义启动方式、布局参数和回执校验。Solver 选择适用的计算路径。工作台只接收策略、进度和研究数据。
- 预检和求解传入同一组布局参数。压缩训练表、完整物理策略和可选研究档案分别计量。GPU 的 EV 查询仍逐手对照原始策略，使用 S3 Full 保留精度。计算本身不生成这份附加档案。
- 需要同时试用两个引擎时，给 `desktop/prepare-trial.ps1` 传入 `-ResidentSolverSource` 和本地 Solver 路径。不传该参数仍可单独准备 CPU 试用。更换 GPU 版本时使用新暂存目录。

## 从已完成的 GPU 策略另存研究

在正式研究库找到兼容的 GPU 原始策略，选 **整树存档格式**，再点 **生成整树档**。原始 RLP 不变，不重新求解。完整（默认）沿用精确 Full；标准和精简将冻结的策略转换成独立的 S3 研究，保留翻、转、河的公共牌与行动；差异在于河牌策略编码和数值残差，并非删街或改树。打开标准/精简档会自动解码所选河牌的 EV、EQ 和行动 EV；零到达组合仍没有可报告的条件值。

有损档的误差属于已编码策略，不等于原始训练策略的可剥削度。两种档均不沿用训练质量分数，持久回执记录源策略摘要和逐项编码误差。此功能需要已有的冻结 RLP；不能把仅存到转牌的库或损坏的策略变为完整三街解，也不是在 GPU 训练时直接生成精简格式。

已有小型公开测试 RLP（204,495 节点、3×4 手牌，2,117,303 字节）经产品存档入口转换并从新建目录对象冷读：标准 931,666 字节，精简 402,053 字节；精简的最大频率差 0.005135 个百分点，最大行动 EV 差 0.000979 bb。这是该算例的测量，不代表大树性能或固定压缩比。可用 [冻结策略验收脚本](../scripts/check-gpu-reduced-archive.ts) 在当前固定版本上核对两档三街的读回，不启动求解。

## 最小复现

遵守仓库实验规则。只有既有证据无法覆盖接口变化时才启动对应验证。
CPU 可以使用 `python -B -m unittest study.test_candidate_pipe` 核查提前退出。
GPU 接口验证可取 Solver 的 `test_resident_layout.fixture()`，在独占临时目录暂存 worker 和 Study。
使用产品的 `residentApi`，1 GiB 显存预算、60 秒、DCFR 两轮，按顺序调用
`plan → solve → evaluate → study`。检查预检布局与训练回执一致、重开根节点
`evaluationState` 为 `ready`。关闭会话并删除临时目录，核对所在卷可用空间。
两轮样本只验通信和存取，不能用于判断收敛或性能。

### GPU Full 保存生命周期升级（db2578c）

本次 GPU pin 从 `8f44632dae53421863331472e1a8fb7697e058ce` 更新到 `db2578cd7e7099f8f2b9adb4107c481325fe68c8`。核对 Core 两提交的 `cuda/worker/` diff：仅 `PROTOCOL.md` 和 `worker.py` 改变；`worker.py` 的变化是独立保存/恢复期限、保存候选和错误回执。建树 `game.py`（Git blob `864f9d9ed1e195a3ee077e78c4b50d1aa4b07088`）、`training.py`、`resident_layout.py` 和 `reader.py` 的 Git blob 完全一致，因而此前验证的 `nlhe-resident-spr-jam/1` 规则可以迁移到新 pin，但仍不可与 Compact CPU 的显式菜单规则混同。

训练期限独立于默认 600 秒的保存期限和 600 秒的失败恢复期限。已验证的完成候选先登记待恢复记录，恢复时通过产品读回器复核输入、归档身份和物理质量后再发布；仅恢复冻结策略时不得显示为 Full。精度目标未达到的有效 Full 仍可保存为迭代上限结果，实际达标标志为 false。此前未产生有效恢复回执的旧失败作业不能由新代码凭空重建。
## 2026-12-24 · GPU Full 写入、校验与登记

GPU/共享 Study 源码固定到 Core `3730a1bedf7283a10ca62059e60e44c7754cbbca`。Compact CPU 的可执行源码版本仍独立固定；其 Python 读档模块改从共享 Study pin 构建。打包、启动和对应源码清单都核查这两项。不能拿上个安装包的 compact 目录直接拼新版本。

- **看见训练结束不等于写完或通过校验。** 写 Full、写端实际触发的逐块字节校验、写入失败后的策略恢复、产品回执和根节点核对、登记后打开是不同阶段。没有执行的字节审计不会显示；字节校验不等于语义解码，更不证明求解质量。校验不通过不登记。
- worker 保存和恢复各有独立 600 秒预算；产品的持久 reader 请求单独有 600 秒期限。本次没有延长这些期限。对已写入的候选，区分产品读取超时、身份/质量回执不匹配与其他登记失败；保留原档和恢复记录。
- 对比产品 v0.3.4 的已签包：旧 GPU worker build 的原始回执仍保留出处并按精确身份允许读取，不允许未知 producer 冒充。

Windows 上使用已有档，只读，没有启动新 GPU 训练：

| 已有档 | 字节 / 公共节点 | 经过正式 Product 的验收 |
| --- | ---: | --- |
| 旧 GPU 策略补值生成的 Full | 2,472,169,312 / 6,586,392 | Compact 正式验证入口返回 saved；StudyStream 根为 check / bet-to:660 / bet-to:1500，过牌子节点可读。另用 Core 完整字节校验约 1.82 s，完整语义解码约 54.74 s。 |
| Direct GPU Full | 1,721,001 / 204,495 | 同一产品入口返回 saved；根为 check / bet-to:100 / bet-to:150，过牌子节点可读。 |

归档摘要依次为 `06f11d77d37fe53c301f6a52f174d250717850e6227bf28eb841ac4ebbc75293`、`1ddc84cde30c714a3abb77b317bdbbe0d2e0912a57b7fae13fcc4583eaebda62`。这里的 saved 是验证命令的成功回执，未将记录写回用户的实际研究库。以上两种档均**不是**外部机器的失败样例。没有在这里验证大树从新训练到保存，也没有生成或发布安装包。定位某次失败请保留该 job 的版本、界面最后状态、阶段与原始错误，以及实际存在的 Full/恢复记录；没有候选文件不能假定可以恢复。

只读复核：从受信回执取 manifest 摘要（不要用待验文件自己宣布的值）。在对应 Core 中运行 `python -B -m study.storage verify ARCHIVE EXPECTED_DIGEST`，需要全语义检查时追加 `--semantic`。两者分别记录，不要把单个根节点的可读性当成完整校验。
## 2026-12-24 · GPU 资源预检故障诊断

v0.3.4 本机观察：正式进程使用 product `05b2a416`、worker `db2578cd`；2026-12-24 22:29:40（UTC+8）resident-flop-v1 目录有临时输入活动，但没有新 Full job 或候选文件。旧界面显示泛化的 CUDA_WORKER_FAILED，无法判断这次是设备错误、主机资源限制、worker 退出还是超时。不能据此指认为 Full 保存失败，也不能确定显存不足。用户当时的准确 range 权重未保留，未以旧研究冒充这次输入，也未重跑 GPU 训练。

新预检入口只保留一份 `resident-flop-v1/last-gpu-preflight.json` 本机诊断（可在应用本地研究工作目录中找到；Windows 正式版通常位于 `%LOCALAPPDATA%/Riverline/CpuS3Trial/independent-original-hu-cpu-desktop/resident-flop-v1/`）。每次预检更新，不累加无限日志。记录开始时间、预算、阶段、真实 worker 源码及 build、输入摘要、各 worker 执行耗时/退出信号/受信错误签名、已返回的节点与资源测量。保留的 stderr 仅含受信模块 traceback 行号及已知异常签名，不保存完整 stderr、参数、范围、凭据、机器标识或原始异常消息。记录写入失败不改变预检结果。

预检 worker 自身明确超时、产品外层 watchdog终止、设备驱动失败、结构回执无效、进程退出及正常显存拒绝分开。真实显存预算依旧由原有规则验证，不会自动降尺度、缩小范围、延长时限或转 CPU。产品将原先共用的求解时限（包含 solver 自身准备）和预检时限分开，两者独立且范围均为 1–600 秒。预检默认仍为新研究 30 秒、原策略重训 180 秒；旧 API 未指定 preflightSeconds 时维持原预检时限。预检内部的 host-commit 后备探测共用同一截止点，而不会重置时间预算；外层进程仍保留原有的 15 秒退出宽限。取消资源预检或断开连接会终止相应预检子进程，不取消已经开始的训练。只有测量到的显存不足才是 OOM；不把猜测资源不足当检测结果。

查找从相同输入复现所需权重和菜单后，仅复测资源预检即可定位。预检仍存在一项需实际证据验证的性能风险：Core 在入口检查 deadline 后，进行 Game、Tree、resident_layout.prepare，后续才再次 poll()；如果建树本身跨过时限，外层进程 watchdog 可能先终止。此轮并未证明该风险为本机事故首因。

### GPU 训练取消和旧档重算

旧档重算默认 180 秒，可单独设置 1–600 秒的求解时限与预检时限；两者都不修改原始冻结行动树。普通训练流由服务端发出当前作业 ID。「取消 GPU 训练」只请求该作业在准备或训练时协作停止，收到引擎取消回执才算停止。仅关闭窗口不触发取消。进入保存、校验、恢复或入库后不支持中止；若点击刚好撞上训练结束，将继续保存并显示实际结果。原解从不被覆盖。没有匹配的运行作业不代表已取消或已入库。

旧 RLP 的 Python 冻结 JSON 可能与产品序列化字节不同。复算先核对原 frozen.json 的 SHA-256 与已保存回执，再仅读取有效 RLP 最多 4 MiB 的 manifest（不扫描策略银行），验证原 manifest ID、嵌入的原输入字节及求解器回执完全一致；然后严格比较原 JSON 与重建 JSON 的全部内容，不允许重复键、未识别字段、范围或菜单差异。允许非语义的空白和对象键顺序变化；新求解使用新序列化字节及其独立摘要，原文件与原摘要不改。此检查不等同于旧策略全量审计。

### 2026-12-25 共享 Study 读档更新

本轮候选的 GPU worker 与共享 Study reader 固定于 Core `6e8a4806f2681ced534b8481ee2f348b75308a0f`，CUDA 与 CPU 可执行源未改变。Full 字节校验对大块使用有界暂存；独立 Core 质量评估避免冗余显示回放。实测范围见 Core `benchmarks/full_readback/README.md`，不宣称产品界面求解速度提高。发布前重新暂存 Compact 和 Resident 载荷，并验证旧档案。

### 2026-12-25 — unified Core source candidate (not a release)

Compact CPU executable, Compact's bundled Study provider and the Resident GPU worker/Study runtime now select the published Core `de712efa690186c597960b72b5c96f7409a2d048` ([Core PR #51](https://github.com/tyRant-yun/AskSolver-Core/pull/51)); the legacy compatibility `components.lock.json` remains independent. The shared Study source digest is `c022de34bf85de1af57dd3dfc979f91aafaf02d118a2e8edfb4dcdb7fde0de03`.

The exact stage probes the independent native-width freeze and adaptive cadence capabilities; neither becomes a default. The policy-lossless reader and its CPU-only RLP dependency closure are packaged and pinned, but access still requires a trusted internal Product `policyHost` injection. Existing Full/Standard/Compact/RLP paths and the default export codecs are unchanged. GPU direct native packed remains a Core research route, not a GUI-enabled save option. Preserve the original thirteen-module production GPU hash; the Core opt-in native hash is a different identity. No new GPU training or wide solve is implied by pin or stage validation. Use the actual build receipt and verify small real CPU save/readback, old archive and source notices separately before release.
### 2026-12-25 — six-path storage P0 candidate (source pins; not installed or released)

The v0.3.8 unified-storage historical Core baseline is `d3d7830221c168f8500e548cf7599d80393da78f`, and both Compact and Resident/Study source contracts select that commit. The independent Study source inventory (107 tracked Python/C++/header files) SHA-256 is `f9263d14fe47132c3e6fb8551451b9e4c578daacd869071cf6c2d75b1df89cce`. The corrected candidate binds the CPU valued archive source and consumed physical-policy digest before publication; the previous staged Windows Full attempt was rejected by the Product source-binding check and must not count as a pass. The official v0.3.7 package uses the previous de712efa baseline above; historical RLP and S3 source identities are unchanged. An enabled storage-target manifest must pass actual installed CPU `candidate.storage_capabilities` and GPU host-only `storage-capabilities` probes, verify the native annex separately from the baseline GPU build digest, and bind the compiled evaluator and all required producer files. CPU capability build SHA is its executable digest; frozen CPU source build SHA remains the outer Compact manifest pin. No source-only capability claim, no default duplicate independent full-tree EV/BR audit, and no silent fallback to RLP for a direct target. For the candidate workbench, verified native valued storage is the default for fresh GPU Full/Standard/Compact; legacy conversion and RLP are explicit choices, never a fallback. CPU defaults to native-width freezing for authenticated 8/16-bit producers; the 32-bit path and explicit opt-out remain unchanged. The preflight reply must confirm the selected target and CPU source-width contract. Historical archive replay keeps its original input. Actual signed Windows package/real selected six-lane storage and recovery gates remain mandatory; the cloud source and host-only hashed-fixture checks are not a signed release receipt.

### Core #53 storage performance candidate (not a release)

The reviewed next CPU and resident/Study pin is `1341c936a808b13ddab8c2ec10dd60142955f555` (111 tracked source files, `ad6594ac2d92164668d34f3cbbc635eaaa080424ad85b8f88ad4a97537bb8174`). The exact Core tree matches the combined candidate validated with policy and all three valued archive modes. `desktop/pin-resident.mjs --write` preserves the reviewed `storageTargetProtocol` and rejects incomplete source annexes. New executable and evaluator hashes must be derived from the actual staged build; neither previous archive identities nor legacy worker pins are rewritten. The new Product strategy-first default is capability-gated on CPU flop only; users retain explicit valued choices, and unavailable metrics are derived on demand. Signed distribution and native GPU actual-path verification remain separate gates.


### Lightweight chance-navigation follow-up (unreleased source)
Core PR #54 merged at 6ae58a2194522b48e9a3520bed7b927476239011, tree 89b361015b67e8593c1b1aa0f26ef05bcbf93f91. The CPU, resident and shared Study pins now select that exact commit; source SHA-256 bca0f1c3d902d46845c108f5a8e0d4205e8c2649f5c1200f95181b0625b0b3df covers 112 tracked source files. This extends the #53 performance candidate, not the historical 0.3.8 release. The chance-menu/1 reader protocol provides legal ordered cards and exact probabilities from parent reach without reading child strategy/EV/EQ; legacy readers negotiate the full-report fallback. Explicit chance reports continue to provide complete EV/EQ/strategy evidence. Source and host-only capability validation are not real GPU or signed lifecycle acceptance.
