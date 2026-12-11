# 历史 Postflop Solver 性能实验

本页说明 [第三方采用记录](../engines/postflop/THIRD_PARTY.md) 所列实验参数的适用范围。历史构建基于 Postflop Solver 的 Riverline 封装；它不是 Preview 2 随包的自研 CPU 内核，也不是上游未经修改的发行件。

并行、分配器和 CUDA 原型为隔离实验，未改变该历史构建的默认引擎配置。[CPU/GPU 调研记录](task-packs/solver-cpu-gpu-2026-12-09.md)记载了分配器等编译变体未取得明确收益；[公开 Solver 对照组说明](https://github.com/tyRant-yun/riverline-solver/blob/db1698e06a7fb06ed7338d505824f7031bf893a3/benchmarks/BASELINES.md)区分实际使用的对照版本。比较时须按同树、同精度、同计时终点核对，不把受限 CUDA 或微基准当成产品加速。

当前产品、发布内核和精确源码标识见[发布基线](product-release-baseline.md)。
