# CPU-only 可用性与质量合同（2026-12-25）

审查 Product `fa94d55`、Core `9e53893`；真实小样使用 Product 已固定的 `14b0a077` Compact CPU 训练二进制和 `6e8a480` Study provider。后续 Core 的 compact 算法/量化没有变化（该范围 diff 只有 `native_memory.rs` 的 guard 更新）。本文不报告用户那棵 8,026,974 节点的大树性能；没有重新运行它。

## 需要修复与已修复的 P0

|问题|证据与处理|
|---|---|
| 无 NVIDIA、无系统 Python 时 Study 被错误禁用 | `runtime/desktop-product-entry.ts` 已知 bundled trialPython，但 `desktopStudy` 仅从 NVIDIA 探针成功得到的 GPU option 或注册表取 interpreter；驱动不存在会丢失前者。正式包 CPU 本身仍有 interpreter，因此这不等于 CPU 入口全部不可用，却会让旧 S2/原 GPU Study 自动注册缺失。补传**已签名内置 Python**，没有 GPU 不启用 resident；保持 GPU 清单损坏拒绝启动的安全边界，不放宽任何签名。 |
| 手动 CPU 与 AI/MCP 精度目标不一致 | `runtime/research/lock.ts` 以前 `Math.round(targetPctPot*potBb)`；5bb×0.1%=0.5cbb 被变为1cbb即0.2%，更小的正目标可能变为0并关闭目标早停。交换合同 `qualityTargetCbb` 与入口共用精确浮点 cbb；receipt 允许非整数。Rust compact CLI `parse::<f64>` 本来正确，Python `str(args.target)` 传原目标，native 早停比较 `half <= target`。升级后队列旧预览身份失效；已发布旧作业恢复保留实际旧目标并另报原始目标是否满足，不重算、不改历史档。|
| 高误差粗研究与达标研究相混 | `compact_cpu.rs` 的 `stop="time"/"rounds"` 仍保存且 Product 标 `saved`，这允许用户看粗策略是合理需求；不等于求解质量通过。`StudyFiles`、`research/context.ts`、当前 AI 节点数据已有“训练·未达目标”文字；工作台首屏矩阵/顶部只给解库类型、范围、EQ/EV，容易误认为均衡。建议在自动打开的结果顶部给不可隐藏的“粗解 · 未达目标 15.874% / 目标0.1% · 训练计时已结束”状态，质量来源、停止理由与是否独立复核分开。不因没达标拒绝保存，也不改输入/精度偷偷让目标通过。本轮仅审查/建议该 UI，与保存 UI 负责人分工。 |

## 为什么 8bit 可能越算越差，而不是 CPU 不会求解

`src/cpu/compact/bank.rs` 的 Packed8 对每个决策分别给 regret 和 average 各一共同尺度；整节点所有动作与手牌共享峰值。regret 编码 signed i8 最大127，average unsigned最大255；峰值较高、其它牌的有效信号很小时，小于约半个量化格的值舍入为0（平均策略归一化只能复原非零比例，不能恢复被消去的信号）。这不是 FP16，而且同时压缩训练 regret 与平均策略。Packed16 使用 signed i16 / unsigned u16，分辨率显著提高；FP32没有这种定点量化。CPU 常规 UI 默认 Packed16；Packed8 命名“实验”并有舍入警告，AI SolvePlan只允许16/32。

**真实微型对照**（同结构、同四张合法手牌组合、同5bb底池、15节点河牌、1线程、每10轮检查、0.5cbb目标、最多1000轮）：

|训练表|实际轮数|停止|最优检查 / 最终 half NashConv cbb|
|---|---:|---|---|
|Packed8|1000|rounds / false|1.198734 / 2.920715|
|Packed16|30|target / true|0.353245 / 0.353245|
|FP32|30|target / true|0.344574 / 0.344574|

该 fixture 的 Packed8 确实发生先低后高、无法达标。DCFR 的误差本来并不保证每轮单调，此结果不证明其数学实现错误，也不能将用户宽树的高误差一概归于 8bit。它证明不能仅靠读取一致、有限数值或低内存为 Packed8 的收敛质量背书。现有 Core `byte_banks_replay_and_preserve_signed_endpoints` 检查端点、7轮策略本身的 replay 一致与多线程确定性，并不验证是否接近均衡。

另外对同一小型原生 fixture 第1轮真实 half=221.354179382cbb，设上下各0.0001cbb的目标，各1轮时分别 `stop=target true` 与 `stop=rounds false`。原生对浮点目标有实际区分，未把它偷偷四舍五入。

## 训练、资源与全流程的成本分离

- Native `Layout.resident_bytes` = `cells * pair_bytes(2/4/8)` + `scale_rows*8` + `plan_bytes`，8/16/32分别是两组训练表2/4/8字节/slot；scale、模板、工作空间没有等比例消失。压缩落盘模式不同于训练表，精简档不能保证能训练超大树，更不能提升均衡质量。
- `compact_cpu.rs::headroom`：独立保留物理可用量的 max(1/8,768MiB) 与 commit 的 max(1/8,1GiB)，取限制；再查可用量。`candidate.capacity` 取训练+replay/restore+controller、编码、独立复核、重开的最高峰；spool 与档案共占磁盘。UI“可用内存”room 是预算上限，不一定是操作系统原始free，不应重复扣留。用户真实 15.71GiB 总 RAM 与约6.24GiB预检额度并不矛盾。Windows Job Object 保护安装失败会拒绝任务；这需要真正无 NVIDIA 的干净 Windows 与受限进程环境另验。
- `CompactTrial` 默认逻辑线程上限（含超线程），并非已测吞吐最优。`Kernel::pass` 每半轮创建 `std::thread::scope` 的工作线程并由 Mutex 分发 turn jobs；训练2遍，每次 quality evaluate 4遍。28线程×2×158（尚未计质量检查）就有8,848次线程启动机会；宽树里是否主要瓶颈取决于 task 粒度、拓扑、内存带宽/NUMA、工作线程数量，必须实测。优化方向：明确 persistent scoped pool 及分块队列、固定同树和收敛点对照；不要盲目把线程拉最大。
- 默认30s是 **训练阶段预算**，包含每10轮的quality检查；检查4次遍历而训练1轮2次遍历，因此10轮20 pass加4 pass仅作为遍历数量估计，非实际%时耗。最后检查无缓存则额外evaluate，可能还有物理replay；冻结、编码、校验、原子发布、读取均在训练后。现有独立 timing 字段分别记 `train_s`,`checks_s`,`audit_s`,`freeze_s`,`post_train_s`,`fresh_readback_s`；嵌套区间不能相加。UI建议改名“训练时间上限”，另显总耗时和当前阶段。CPU native/packaged/API 固定1000轮上限，无resume；即使用户输入更多研究轮数或更长秒数也可能只跑1000。测试用同一目标、同一精度、节点和输入来确定每轮耗时及达标率，再考虑版本化提高上限或可续算；不是将时间改长就证明完成。
- 质量检查保留 `last`（仅当前轮），没有“最佳已见策略 checkpoint”。如果目标未达，保存最终策略而非最佳曾见值。建议先显示最佳与最终质量作为诊断；若考虑 checkpoint，测 snapshot/重算/内存与磁盘成本，不在每次检查默默复制整个大树；Packed8不可把少量低运行成本包装成生产级收敛。

用户现场观测（非本次重跑、非计时基准）：宽 SRP 的 300s 训练预算、Packed8、界面实际显示 S3 158/1000 轮、half=73.218cbb（14.6436% pot）；冻结策略 12.614GB、保存已超过448s，Python 约占1核心。训练预算不覆盖保存阶段；冻结/保存问题由独立存储链路审计负责，本文不将截屏数值当作本次独立重现实证。线程启动次数是有并行 jobs 时的代码结构推算，非 profiler 实测。

## 可重复验收

```powershell
node --import tsx --test tests/solver/desktop-resident.test.ts tests/solver/research-jobs.test.ts
$env:VITE_COMPACT_TRIAL='1'
npm run build
$env:CPU_ONLY_PAYLOAD='<当前已认证 Windows payload，含compact和study-runtime>'
$env:CPU_ONLY_OUTPUT='<独立证据目录>'
node --import tsx tests/solver/cpu-only-smoke.mts
& "$env:CPU_ONLY_PAYLOAD/compact/python/python.exe" -I -B tests/solver/cpu-native-precision-smoke.py "$env:CPU_ONLY_PAYLOAD/compact/compact-cpu.exe" "$env:CPU_ONLY_OUTPUT"
```

`cpu-only-smoke.mts` 使用真实 pinned 原生 CPU、产品实际 research API、真实浏览器工作台，不传GPU Worker；仅模拟查找 NVIDIA DLL 的空目录和禁止系统Python查找，不是 Windows Sandbox/物理无显卡机器。一个小而故意未收敛的三街 fixture（14,262节点、两个实体组合每席、FP32、1线程、1轮）走 5bb×0.1%=0.5cbb 的预检、执行、保存、三街 node/combos 回读、AI当前选择/质量，文件可读但不能视为GTO。禁止外网与新大树。报告及截图保留在明确指定的输出目录；测试工作区结束后仅删除自己创建的 scratch。

后续正式验收矩阵（不可把本轮替代它）：
1. 真无NVIDIA且无系统Python的Windows 10/11 x64干净机或VM，正式安装包，首次启动、CPU可见、GPU显示不可用、旧S2及新S3打开、AI当前节点；无驱动/外网的环境均不应阻塞。GPU清单实际损坏仍拒绝，不混淆可选硬件与不能信任的安装文件。
2. 小/中/常见大树，宽范围 SRP + 3bet；16/32 × 1/物理核/逻辑核数，逐轮曲线和净峰值，固定误差门（0.1%或明确用户目标）比较 time-to-target；Packed8作为实验对照，报告失败率，不能仅比较30秒跑多少轮。
3. 大树超出内存时预检给出培训表与写盘分别的需求和调整建议，真实低 RAM/commit/disk 分别测阻塞，不偷偷缩树或转 GPU；必须测试实际流程完结、冷重启、回读/校验和AI节点证据，而非只跑 native training。
4. 故意低轮数、达到目标、时间结束未达、审计失败、取消阶段分别核对 UI；未达标能保存但必须明显标粗解，语义与元数据一致；AI不得以 `job.status=succeeded` 或归档校验通过宣称已收敛。

## 工作台求解质量显示（后续 P0 修复）

主工作台通过已打开归档的 manifest、gameId、根节点底池及本地受管 receipt 提取质量；有可对照的归档目标和 CPU 评估值时同时校对。实际和目标统一用根节点底池，深入后续街不变。缺失、不一致或旧档证据不全时，不把归档校验、已完成或未知数值解释为达标。已达标不额外显示提示；未达标显示一条非阻塞的质量提示，保留训练/物理策略评估来源和停止原因（时间、迭代、目标、未记录）。

在上述测试增加 `CPU_ONLY_QUALITY_UI=1`，从相同已冻结输入生成一次小树，保留真实 RLS 及测试专属目录的 catalog，冷重启后完成中英三街浏览和截图。另执行 `node --import tsx tests/solver/cpu-quality-reader-smoke.mts`，仅重开同一小档复测实际未达标、模拟旧目录缺少 receipt 质量元数据，以及已达标的前端受控正例；后者是 UI fixture 而非实际档案已达标声明，不启动求解。两类结果均支持继续浏览，未知不宣称达标，达标正例不重复展示提示。
