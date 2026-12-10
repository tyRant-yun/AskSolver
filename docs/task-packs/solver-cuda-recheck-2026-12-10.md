# CUDA 架构接续：先缩短 GPU 迭代之外的路径

2026-12-10，RTX 4060 Laptop 8GB / 驱动 596.36。CUDA Driver API 初始化成功，未安装 CUDA Toolkit，未改产品 Solver 模式。

## 冻结结果

源仓使用 GPU 原型的既定 `gpu-turn-full-multi`，输入 SHA-256 `b3b0e082e466ca881f15f47df97b14399351c3626b24f7cdcdcc149d5092ccd8`。双方 1,128 等权组合，OOP 转牌 50%，河牌 50/100/200%；两方各 50 轮，达到 0.5 centibb 质量门槛。同机单次顺序冷进程诊断，不是稳定倍数或产品实时承诺。

| 路径 | 冷进程 | 主求解统计 | half NashConv，centibb |
| --- | ---: | ---: | ---: |
| 现有 16 线程 CPU | 182.5 ms | 81 ms | 0.33987 |
| 现有 CUDA 原型 | 1,268.7 ms | 524.9 ms，含初始化等 | 0.34092，独立 BR 检查 |

GPU 50 轮 59.5 ms；物理排名 80.3 ms、前缀准备 136.5 ms、CUDA/PTX 初始化 105.6 ms、独立 BR 81.8 ms。另一次 GPU 首屏读取进程约 203.1 ms，没有与 CPU 首屏计时混做单一比率。原型缓冲约 31.4 MiB；这不等于任意规模树的 VRAM 需求。

## 下一项工程与验收

1. 先保持精确同树：Rust 编译连续布局的节点、合法组合、物理牌面及阻断前缀；按输入身份缓存结构，不缓存解。进程常驻 CUDA context、regret 与 reach 数组。先量削掉 Python/冷进程准备能省多少。
2. 原型已实现阻断/排名前缀。对照「原 CPU → 同口径 Rust 预处理 CPU → GPU 常驻」，勿把既有算法重复算成新增收益。再根据 profile 决定分层批量、融合还是 CUDA Graph。扩到有 IP 主动下注、加注、抽水、锁定等树形需要独立正确性验收。
3. 比较时冻结范围、菜单、筹码、抽水、出张、独立最佳响应质量；分别记录冷启动、热运行、首个可读策略页和完整可恢复导出。以正式优化 CPU 为分母。100× 为挑战目标，不计缩树、删分支、降精度或把吞吐作单局耗时。
4. 4070 SUPER 主机恢复后先复测冻结用例，再加至少 5 冷 / 10 热重复，记录中位数、尾延迟及峰值内存。严禁把论文相对其他实现的峰值当作本项目的实际性能。

[已有实测](https://github.com/tyRant-yun/riverline-solver/blob/a12ac3c/docs/PERFORMANCE-CPU-GPU.md) · [NVIDIA CUDA 最佳实践](https://docs.nvidia.com/cuda/cuda-c-best-practices-guide/) · [GPU-CFR 研究](https://arxiv.org/abs/2408.14778) · [TexasSolverGPU 发布范围](https://github.com/bupticybee/TexasSolverGPU/blob/main/README.md)