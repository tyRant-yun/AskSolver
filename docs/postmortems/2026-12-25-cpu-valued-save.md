# PM-005｜CPU Compact 求解后保存等待 688 秒

- **发现：** 2026-12-25，真实宽树 CPU Compact 现场自然完成；耗时主要不在训练或磁盘写调用。
- **状态：** 已观察 CPU 保存阶段严重成本；优化候选仍待同源对照，未证明实际宽树收益。
- **证据：** [公开端到端性能现场记录](../research/solver-end-to-end-performance-gate.md)、[CPU 保存观测与阶段契约](../cpu-save-observability.md)、[Core 复盘](https://github.com/tyRant-yun/AskSolver-Core/blob/a121a3870497edadcb0fb5a92d520e75e0ddff5e/benchmarks/ENGINEERING-LESSONS.zh-CN.md)。以下为维护者核准公开的另一场现场脱敏统计；原始逐段报告尚未归入公开仓，无法独立按此表复跑。无牌面、私有范围、原始解或机器路径。不要与公开文档 300.605s 训练/448s 未完成保存事件拼接。

## 观察到什么

这次已完成现场约 8,026,974 个 public nodes、active training=20、16-bit、CPU Compact；冻结 spool 8.398 GiB，最终存档 2,188,300,464 B（2.038 GiB），native train 200.8165s，freeze 5.7513s，保存 total wall 688.357s，post-train elapsed 706.859s，writer 687.134s。

| 记录阶段 | 秒 |
| --- | ---: |
| River residual | 240.419 |
| Quantization | 188.334 |
| Decoded replay | 82.261 |
| Raw eval | 89.681 |
| Spool read | 20.439 |
| Compression | 17.136 |
| File write / fsync | 0.751 / 0.035 |

计时存在父子跨度，禁止全部相加得总时长。River residual、quantization 与估值/回放三类记录合计约 600.8s、相当于 writer wall 的 87.4%；由于可能存在父子计时重叠，这不是严格排他的净归因百分比。写调用时间也不等于 SSD 实际物理吞吐率。每 worker 18.55 GiB 是保守 8×bank 估计，并非实测 RSS；并行余量 8.364 GiB 导致 admission 选择 1 worker，而非执行中降级。实际归档成功并不表示等待可接受。

## 根因与旧约束失效

当前可确认：储值档案生成不是简单压缩已有数组，量化后有针对解码策略的回放与残差计算，且 memory admission 抑制并行宽度。旧测试若只检查能否保存六节点/小树，很难揭示大档原生生成及校验成本；训练用时不能代表用户拿到首个可读结果的总时长。具体各段的共享工作、内存高水位及可移除重复计算仍需采样证据。

## 修复方向与取舍

已有 [存档取舍 ADR](../design/solver-storage-decision-2026-12-25.md) 区分策略优先档与带值档案。评估 native-width freeze、减少冗余回放、显式延迟求值、实测 admission 与受内存预算约束的并行；不要只增加线程或删除完整性/数值语义检查。默认更快首读可能付出冷 EV 延迟或少存字段，必须明确覆盖语义与缓存键。不能把 18.55 GiB 估计当作已分配内存或依据删除必要检查。

## 预防、验收与后续

对同一固定公开策略及同一存储语义，用现有 [固定策略性能 runner](../research/solver-frozen-performance-runner.md) 或受控阶段 gate 记录 wall、独立原生跨度、实际 encoder 并行、峰值 RSS/临时字节、文件大小、真实首次重开和质量。候选收益没有通过同源测量不宣布已提速。待将本场脱敏原始计时与公开来源版本、环境锁定后补链；即使无需重训，仍要实测保存与首读。禁止为了过轻量 gate 重命名或藏起保存慢阶段。

[索引](README.md)
