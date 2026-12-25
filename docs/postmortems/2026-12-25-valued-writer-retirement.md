# PM-012｜CPU/GPU 带值档案保存的结构性延迟与退役决定

- 发现：2026-12-25，CPU Compact 已自然完成但落盘等待约688秒；正式 v0.3.8 GPU Standard 的保存等待约211秒，其中 writer 207.321秒。均为脱敏现场观察，不是控制同源对照。
- 影响：用户选择“已完成”的求解，仍需长时间才能获得可重新打开的研究。问题主要不是写盘、常规压缩或此前额外高精度后校验。P0 工程边界：用户得到可研究策略之前的后处理。
- 状态：真实已观察；Core #52的直接写入及低过度验证早已合入，仍有带值 writer 本身的结构性成本。维护者已明确选择全新求解仅写完整策略；生产 CPU三街/GPU flop直接策略档、自动按需EV/EQ与发布实机尚需实施和验证。此复盘不认定已修复或正在发布。

## 现场证据

CPU Compact（另见[PM-005](2026-12-25-cpu-valued-save.md)）：8,026,974 public nodes、16-bit、active training20；native train200.8165s、freeze5.7513s、save total688.357s、writer687.134s，archive 2.038 GiB，spool 8.398 GiB。River residual240.419s、量化188.334s、decoded replay82.261s、raw eval89.681s，spool read20.439s、compression17.136s、file write0.751s/fsync0.035s。父子计时可能重叠，不把全部相加当总耗时。

GPU Standard：正式0.3.8 Product cdb242af… / Core d3d7830…，3,393,950 public nodes、两座位169/565 combos、200轮。前段27.696s、save phase211.442s、writer207.3209639s；archive 1,463,535,052B，nativeStage 1,097,282,046B（读1,097,168,300B），physical decode 4,157,376,000B，50 groups、实际 encoder_workers=1。native plan 的 estimatedBankHostBytes=2,630,444,384B、reopen=2,884,775,980B 为估算，不是实际RSS。

| GPU阶段 | 秒（各计时可能重叠） |
| --- | ---: |
| codec | 78.462 |
| residual | 56.195 |
| raw evaluation | 24.784 |
| decoded replay | 22.278 |
| source wait | 36.896 |
| compression | 0.459 |
| file write / fsync | 0.454 / 0.038 |
| optional verify | 0.237 |

公开材料只使用维护者核准的匿名聚合，不含真实牌面、范围、机器路径、数据原档。原始逐段收据当前未随仓公开，不能独立按此现场复跑。以上阶段可含父子/重叠，因此不能合计求 exclusive wall；调用write时间也不是SSD物理吞吐量。

## 根因与已经做过但没消除的成本

- GPU RLP中转曾用于参考互操作及精确锁验证，后被错误复用为正常存储。Core #52 + Product #151 的 direct frozen target 已去掉不必要整档RLP中转，writer-index/root及按需块认证已替代默认额外独立全树数值复核/重复全字节扫描；[PM-006](2026-12-25-storage-pipeline.md) 与[既有性能记录](https://github.com/tyRant-yun/AskSolver-Core/blob/d3d7830221c168f8500e548cf7599d80393da78f/benchmarks/flop_save/README.md)记录该决策和实际收益。不是此次仍“漏删一道 validate”。
- GPU native freeze保留 E6M9, host将 representative散射物理bank，Study Standard/Compact 做 raw eval、量化与 decoded policy replay、residual。它们为旧存储语义本身建立旧值修正，而不是可选 audit。简单删除 residual 或写0会破坏旧档。源码 [GPU frozen](https://github.com/tyRant-yun/AskSolver-Core/blob/d3d7830221c168f8500e548cf7599d80393da78f/study/gpu_frozen.py) 的 requirements 固定encoderWorkers=1，save_native_s3→save_banks实际 workers=1；Core 324fede仍保持这条串行路径。已有 CPU 共享 bounded overlap/ownership工作没有在GPU胶水层复用，属于工程契约遗失，不是数学要求。CPU此场并行 admission 也非运行中降级，保守8×bank估算造成仅能单 worker；不能将估算误作已分配RSS。
- 结构性 Know Why：旧 writer 的验收目标是“有值档案原义与重新读取报告一致”，新产品实际需要先得到可信完整策略。局部优化、缩小档案/精度、去掉二次校验仍然没有改变根目标，于是每个新增路径反复继承 raw/decoded/residual 成本。非必要的默认价值计算应该离开保存主链路，而不是牺牲旧语义。

## 对照：哪些方案曾有价值、为什么退役

Postflop Solver pinned [serialization](https://github.com/b-inary/postflop-solver/blob/9d1509fe5077d019825f833eed04b16d342dfda1/src/game/serialization.rs#L938-L955) 对 River 深度的完整策略只序列化策略存储；[load/finalize](https://github.com/b-inary/postflop-solver/blob/9d1509fe5077d019825f833eed04b16d342dfda1/src/game/serialization.rs#L1250-L1257) 载入后恢复 counterfactual values。该设计将策略和可重建值分离，值得借鉴；并不证明我们的宽树打开必须同步全树求值或使用相同 codec。TexasSolver pinned [策略导出](https://github.com/bupticybee/TexasSolver/blob/00f4f16d1c11af53d3b32d04f27432616d50cdde/src/runtime/qsolverjob.cpp) 根据导出街数产生策略，并对全河牌导出的资源成本有明确提示。其 console 对照只有 flop 导出，不是完整研究档，不能参与全档速度排名。

同机器公开 FLOP-PAIR-02，318,852节点、单次 SRP 测量：CPU train6.570s / save2.749s / total11.162s；GPU train7.598s / save1.463s / total13.705s；PFS train8.055s / save0.307s / total9.641s。对照文件不同组织、带值内容、算法/轮次，首读和检查边界也不同，不声称相同存储格式或外推千万节点。它能证实端到端 TTV 不能只盯训练；已有研究读写内容和证据仍保留。

两个未部署的小固定来源候选（独立来源为公开合成，不是现场大档）：
- GPU 两worker valued候选 source 404f4e33… 对137,849节点、64/96 combos、同一 native source，交替3对：Standard median3.612→2.220s，Compact3.331→2.202s，块hash/值/源一致，actual workers1→2，RSS各约+15MiB；单worker兼容/取消/异常恢复合同依然保留。无真正CUDA/Windows大档A/B，未证明该优化可在真实大bank准入。仍计算 raw/decoded/residual，不能根治选择目标。
- GPU native strategy-only 独立 host prototype 在同一固定来源的 paired save 比较，shared case policy0.268s vs Standard0.875s（418,091B vs859,402B，约51.4%减少）；另一不对称 case policy0.105s vs Standard0.757s。相同冻结来源，但新策略档不保存旧值平面/残差，不能称完全相同文件语义的性能提升；现指标补算由固定策略 reader 另做。该 prototype 证明 native source→lossless relative decoded E6M9 strategy 路径可以免值生成，尚未部署产品/工作台/真实CUDA链路。没有现场重现速比。历史小 CPU policy研究（约20.16MB frozen spool）也验证策略-only不需要EV写入，详细[源仓证据](https://github.com/tyRant-yun/AskSolver-Core/blob/324fede95477a131e509f14faf54f5a1fbcf750d/study/POLICY-LOSSLESS-RESEARCH.md)。
- 具体候选未进入官方 source baseline 时，不给不存在的 GitHub 提交链接或把局部合成试验报告说成真实发布。

## 决定、预防与验收

所有**新** CPU/GPU 求解只生成完整策略+必要 source/权重/拓扑/索引认证，自动异步固定策略EV/EQ；不再展示或通过正式入口生成旧S3 Full/Standard/Compact或RLP。不将已有档案删去/迁移，不盲删旧 read/evaluator/math/研究对照；未知档案明确拒绝。新NodeLock若暂不支持同一策略 publication，明确限制新实验，保留既有结果和引用。旧值生成实现的保留依据是 Git history、原实验与最小共享依赖，不是生产“高级选项”。如同一未来策略新 format 由新 decoder实现，兼容边界须显式定义。

- [退役入口审计与门禁](../design/strategy-writer-retirement.md)：按实际 GUI/API/CLI/MCP、preflight、workspace/recovery与打包 capability 检查每条路径，无旧隐式 fallback、source identity不降级、保存/恢复失败可见。数据完整性、预算、原子 publication与不确定 recovery 要求不变。fresh writer-index 与导入/full semantic区分；默认不做多余FP64 数值审计。
- 当前策略与按需 EV/EQ 的验收由同一真实 immutable source完成；CPU flop/turn/river、GPU flop 以实际 staged producer/read/reopen证明，切换节点、低频、阻断、deferred、冷/热指标与取消均核验。旧档独立兼容/未知格式 fail-closed。固定 moderate/wide 公开可复现来源的保存wall、RSS和临时磁盘、首个可读策略、冷/热值尾延迟，以预定预算决定是否完成；不能只测训练或小样本宣布宽树通过。观察值、合成实验、source合并、正式发布、真实现场分别记，不把取消无关重测当作省必要真实性能证据。
- [新存储ADR](../design/solver-storage-decision-2026-12-25.md) 是已确认方向；本 docs-only 候选不改变生产代码或读写实际用户文件。

[索引](README.md)
