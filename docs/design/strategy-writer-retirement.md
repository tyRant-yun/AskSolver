# 新生产策略档：旧 writer 退役与入口核对

状态：2026-12-25 维护者已决定所有新 CPU/GPU 求解只保存完整策略、EV/EQ 自动按需；本文件是源码级退役方案和门禁，非已经部署的产品事实。基线 Product 95cfe1df51352c6f7c6f689b5d1176470a979ae1，Core 324fede95477a131e509f14faf54f5a1fbcf750d；v0.3.8 产品 cdb242af… 的后端 pin 均 d3d7830221c168f8500e548cf7599d80393da78f。已发布版本的实际行为不追溯改写。

这里的“完整策略”是完整被接纳树/明确子树内所有合法动作、物理组合/发牌映射的最终平均策略；不是旧 S3 Full 预计算前街值＋河牌策略，也不是无条件展开为 FP32。原 native 量化并非新档可再额外量化的授权。只持久化策略+必要不可变元数据、拓扑/权重、认证 index、source/producer/mapping/quality身份，独立固定策略 metrics 自动请求当前可见节点，不同步重算全树、不给未知值填0。参见[决策](solver-storage-decision-2026-12-25.md)与[实测复盘](../postmortems/2026-12-25-valued-writer-retirement.md)。

## 1. 新生产写入口必须封闭，旧档读取不等于旧档生成

| 入口 / 函数（在上述源码中核对） | v0.3.8 / 当前主干行为 | 新产品退役边界 |
| --- | --- | --- |
| GUI CPU src/modules/analysis/CompactTrial.tsx::CompactControls、storage-selection.ts::cpuStorageSelection | 模式初始 compact；Full/Standard/Compact 及显式 flop policy，legacy save 另开关，显示 audit | 移除三旧模式及兼容写菜单、三档预估与切换/旧 numeric audit 的提示。唯一策略目标自动填充；CPU flop/turn/river 依真实 producer capability。非支持街返回不可用，不切旧档。保留训练 bits/rounds、可选必要字节核验与资源限制。 |
| CPU runtime/engines/compact-trial.ts::settings, assertTarget, request(plan/run), research, job；desktop/compact-entry.py | settings.mode 仍旧三值，targetIntent optional；无 target 会走 legacy；policy 模式与 compact mode 共享 wire alias | 入口需要明确策略 profile、严格核对 preflight 和 run 相同 intent，拒绝缺/旧 target 或原 audit 篡改；在创建作业/训练前 fail closed，再由 staged worker 验证一次。策略 mode alias 仅作为 wire/历史 decoder，不能触发 valued writer。 |
| CPU recovery compact-trial.ts::request(frozen-sources,resume-frozen), readFrozen/storeFrozen，Core cpu_frozen.py | 旧 retained.request 可重走旧目标或源/版本不符而不可见 | 新 lease 只允许相同新 profile恢复；旧未发布 valued lease不自动转换、不重新训练、不默默完成旧 writer；显式显示不兼容或受控、经核实冻结来源后的新策略 recovery/migration（新目标新收据）。已完成的旧结果仅恢复读取/既有登记，原件保留。 |
| 旧 CPU runtime/server.ts /api/analysis/cpu-study→runtime/analysis/real-service.ts::saveCpuStudy→runtime/engines/cpu-study.ts::writeCpuStudy；RealAnalysisPage.tsx::saveArchive/canArchiveCpu | 非 tools/非参考且非独立旧 upstream 路径保存 S1/S2 子树/整树；现代独立产品有限制，但源码路由存在 | 删除/拒绝该**新写** route，或确证仅私有开发实验可达且明确隔离。相关 GUI按钮不再导向旧 writer。不能误删 legacy saved native/session 的读取、旧 S1/stream reader 及 studyAction 共用逻辑。 |
| GUI GPU ResidentFlopPanel.tsx::plan/solve 流程、storage-selection.ts::gpuStorageSelection、ResidentProgress.tsx | RLP/Full/Standard/Compact，旧 directFull/reducedArchive/useLegacySave、RLP失败后重新转换 | 唯一完整策略。删旧输出与“无能力就兼容/RLP”说明、advisor/retry old valued 模式；plan+solve+routed profile 都须绑定，原 AI/UI状态映射勿以 old Full 作为完成。保存失败只保留 authenticated 冻结源，按同一目标重试。 |
| GPU server /api/analysis/resident-flop→residentApi::plan/solve，nativeMode, nativeTarget, nativeQuote, publishNative | targetIntent optional；nativeMode=full/standard/compact；无 target/directFull/reducedArchive 时默认 RLP，legacy flags 仍能 bypass | profile discriminator 必须区别 policy-lossless-1 与 valued compact 两个同名 mode：仅策略命令可产生实际新档，拒绝无 target/旧 flags/伪造 profile。发布以 PolicyArchiveReader/root/evidence 证实真实策略档并登记；不可用时训练前返回错误。GPU当前 flop 限制独立于档案。 |
| GPU 已存支持 ResidentTools.tsx::归档整树、ResidentFlopPanel.tsx::retry、residentApi op archive/evaluate、resident-archive.ts::archiveReducedPolicy/finishReducedSave、prepareEvaluation/registerStudy | 旧 RLP 可转换 saved Full/Standard/Compact；evaluate 可能先执行 valued 归档再登记 | 把“读旧策略/按需评价”与“生成新旧值档”拆开。保留旧源只读、用户指定原样 export/copy、按需查询；去掉生产新建 valued 归档，显式转换若支持只产新策略档。未知旧文件安全拒绝，不自动覆盖/删。 |
| GPU native recovery nativeRecoveryInfo/nativeRecoveries/recoverNative/preflight、CPU/GPU compute jobs | lease mode既有 valued；desktop-compute-jobs.ts/contracts/compute-jobs.ts storage enum为 full/standard/compact/rlp | 新真实 lease按 profile/producer/source/hash精确恢复；legacy valued pending 只读或明确阻塞，不能自动执行旧writer；完成状态须有新档 manifest/登记证明，保留旧 journal 的历史 label decoder，UI新 job不标Compact。 |
| CLI/MCP/内置AI contracts/research-solve.ts::solvePlan、runtime/agent/{client,cli,mcp}、runtime/research/{service,lock,agent-engine,model}、jobs/research.ts | solve.preview/submit共享 service 再调 cpu.research，旧 plan.mode/ audit；可能绕过 GUI | 已有未合 AI 候选 64490b4 的 requirePolicySolve/policySolvePlan、authenticated capability gating、旧 intent journal decode 是方向。合并后检查 CLI/MCP及内置全部调用同一 service，加伪造 target/missing capability的拒绝；不能只检查展示选项。已完成的老 job receipt 仍按原语义可读，resume 不自动变换 target。 |
| NodeLock contracts/research.ts、runtime/research/lock.ts、desktop/research_lock.py::_save（evaluate全窗口→store.write S1）及 CUDA lock_worker.py | 新 constraint/experiment 实际写旧S1或旧RLP；精准GPU锁引用需原 RLP+输入，部分现有 reader 不支持新策略 reference | AI 64490b4 已提出新 NodeLock 暂不可发布而旧结果仍读；当策略-only新 producer/合法约束参考、验证齐全后再开放。所有入口应同样拒绝直达旧writer，不为该特性保留生产旧写后门。研究级 GPU lock tool 不自动成为产品能力；已有锁档/参考数据不主动删。 |
| Core study/candidate.py::main/options/run/--mode/--target-intent、study/archive.py::save_tree/save_banks、study/storage.py::save_once/migrate/main | 正常 CLI 默认 old mode，valued math仍共用；未认证 target 可进 old writer | staged production launcher/worker 只接受明确策略 target；若研究CLI保留旧实验，标 research-only且不在产品 API/默认包 advertised capability。不要盲删 archive/physical/stream_eval/replay/codec 等老 reader 或数学/基准依赖。 |
| Core cuda/worker/worker.py::main/preflight/solve（--direct-full, --direct-study, 默认 RLP）、study/gpu_frozen.py::requirements/save_native_s3/resume_native_s3、研究 save_rlp_policy | native三档/旧 RLP/valued lease | 已有独立 gpu_policy_frozen.save_native_policy 主机 prototype（无真实CUDA/GUI发布）可复用；worker profile route、quota、真实 freeze/teardown、lease、reader验证/cleanup均要接入。不能把策略目标当 --direct-study compact，也不能默认先展开并写 full RLP。 |
| 打包能力 desktop/stage-compact-trial.ps1、stage-resident.mjs、pack-compact-trial.ps1、runtime/desktop-resident.ts、contracts/solver/{compact-worker,resident-worker,storage-target}.json/ts | 当前打包强要求多个 valued profiles | 真实 staged source/worker binary/decoder hash 和新 policy-start streets/profile须一致；只 advertise新可写能力（旧版reader的支持列独立）。数据库/格式历史不能改来宣称旧 writer 已下线；发布前重新 pin 与实际产品 stage。 |

这里的文件清单不代表每个一定删除。应按 reachability+调用合同先封闭生产，再去掉真正孤立接口。对于没有验证价值、没有受支持运行时/读取引用的旧 writer 文件，从产品打包/默认入口移除，保留 Git 历史及事故文档、可复现基准。若共享兼容 decode、直接 math 或证据 benchmark 仍依赖它，保留最小隔离源码/研究入口，清楚标 research-only。不要以“客户不要求向下兼容”为理由把旧用户数据删掉；旧已认证档可保留可读，未知/不支持格式明确拒绝，不自动转写。旧 RLP 的原样复制/导出是数据可携带，不等同再次求解写 RLP。新 RLP 或 valued “保存为”功能均不列生产能力。

## 2. 候选与当前状态，不要提前宣布完成

- Product 95cfe1d 尚未实现该决策；历史 policy-first-integrated db0003e（含较早 pin）与 UI 34d68c2 是显式 policy-first/兼容入口研究候选，不代表本轮唯一 writer。64490b4 是 AI/CLI/MCP source-only候选，绑定策略 profile 和新 NodeLock block；它本身不保障 CPU三街及GPU实际 producer。
- Core 324fede 已合入 legacy strategy/value读取层分离（Core #55），不是全部策略新 writer 或 GPU 加速已发布。旧 reader 需要的共享 math 保持。
- GPU native policy 主机 prototype 已在固定合成来源对照，实际 GPU/CUDA、生产 CLI/lease/stage/runtime/GUI未完成；旧 value 两worker 候选404f4e3优化了有值语义，非策略-only产品，无需为旧 writer 再做正式生产集成。保留实验/复盘，待该语义被独立研究需要时可从源历史恢复。
- 部署只在四路径实际已支持 CPU flop/turn/river + GPU flop 均完成验收后逐项标 fulfilled；暂不支持街/模型/constraint应禁用。新 root/river策略可读与自动冷EV、EQ可读为不同合同；模型未获值不应推断或写入0。

## 3. 具体退役门禁与证据范围

1) 基线先做真实 production 静态/contract清单，测试 API/GUI/CLI/MCP/preflight/prepare/recovery 的 old mode、遗漏 target、旧 flags、过期/不兼容能力均拒绝且 worker 未开始；同 profile新 writer只有一次。验证 default 和实际 capability；保存 menu/CLI 不再提供可调用旧 writer 的入口，不能只是 CSS 隐藏。复用 tests/solver/storage-default-route.test.ts、storage-target.test.ts、storage-stage-capability.test.mjs、research-jobs.test.ts、tests/mcp/research-client.test.ts。
2) 对四新路径用固定合成 mixed/blocked frozen policy（一 backend同源）通过真实 stage writer→目录/策略 root/child/完整 combo support 校验。没有 EV/BR/valued residual 生成、没有不必要的完整 durable RLP；fresh writer/index/认证readback仍存在。旧路径的数值合同测试仅针对历史 decoder或实验明确复现。不要让同一批六旧 writer 检查为每次文档/前端改动强制重训；历史证据不是当前门禁通过。
3) 真实产品首次打开策略、自动异步当前节点EV/EQ，切换node/seat/study/街、缓存identity与取消、错误信息、低频/阻断/未知正确呈现；对同一 frozen strategy 的固定策略 independent evaluator 核验 cold/warm，禁止由另一完整解推断。无大树新训练时可用固定公开策略完成受控保存及重开测试；真实 CUDA/CPU native 生产入口至少保留必要的 tiny fixture evidence。
4) Recovery故障独立测写入、fsync、rename、publication journal、catalog、source-retire；旧unknown identity的恢复要独立完整策略解码验证，而不是重复高精度EV。原档、已有锁参考及未完成 frozen source不主动删；旧 unsupported明确提示。导入全字节/语义鉴别、不执行档内内容。
5) 同源 moderate/wide 冻结策略测 save wall/RSS/temporary peak、实际档位bytes、first usable strategy、p50/p95 cold/warm EV、上限及取消。预算先定；候选若未达不得标完成。新策略档与旧 valued档内容不同，不能仅凭墙钟/体积宣称无损同语义加速，或重新强制旧有值路径只为回归数学。

相关：[现有六路径历史验收](storage-six-path-acceptance.md)、[端到端性能](../research/solver-end-to-end-performance-gate.md)、[旧RLP中转复盘](../postmortems/2026-12-25-storage-pipeline.md)。新增文档只在完成同类修复合入并实际测试后再更新状态，不声称本提交已修改入口或通过真实操作。
