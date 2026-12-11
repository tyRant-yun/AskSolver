# M-20：CPU DCFR 两份持久训练表用 f32

早期 e5e04d3 只改变 regret，本轮 d3eb86c 在新候选的融合 DCFR 路径同时改变 regret 和 average。构建使用 `--features f32-training-banks`；运行日志须显示 `training-bank-cell-bytes 4`。本地 f64 对照仍可复现，不作为首版候选的默认训练容量假设。这不是所有算术的 f32 移植：节点归约和现有审计仍使用 f64，也没有宣称已去掉审计用的整张归一化策略临时表。

## 容量与验收口径

每行动单元的两份持久值由 16 字节降到 8 字节。真实 HU 100bb BB-check 三街的两份状态理论 8.88 → 4.44 GiB，双边可首下注的对应值 56.28 → 28.14 GiB。这不是进程峰值，也不是三街已接纳的证据。发布方案仍需分片和有界的审计/归档；不凭 f32 上调 Windows Job 上限。

同一帧、两尺度加注转牌、Windows 1 GiB 硬限、原始树与输入权重不变。双方均 180 轮；改表示后不要求 bitwise，先过原有的 0.1% 底池门槛，再逐行比策略差异，并用独立 f64 工具重读存档。局部策略允许在接近无差异的动作间变化；即便全局可剥削度一致，也应单列有到达权重的关键产品节点做复核。

| fixture | 原 M15 f64 内部 gap | 双 f32 内部 gap | 门槛 |
| --- | ---: | ---: | ---: |
| 576×407 | 1.997577314 cbb | 1.992719370 cbb | 2.0 cbb |
| 352×416 | 2.390782331 cbb | 2.388382563 cbb | 2.4 cbb |

平均逐动作概率差在 576×407 和 352×416 分别为 0.177 与 0.151 个百分点；根节点平均 0.0915 与 0.0541 个百分点。全树包含个别差异近 100 个百分点的条件动作；差异至少 10 个百分点的动作值分别为 11,171/5,250,203 与 8,728/3,659,520（约 0.21% 与 0.24%）。这是未按到达概率加权的指标，不能把局部极值当成所有节点失真，也不能对用户宣称策略逐项不变。

独立复算分别为 1.992719369836201 和 2.3883825634995195 cbb，与候选内部值一致，均达 0.1%。[汇总原始指标](../../benchmarks/results/f32-training-banks-turn.json)。计时没有同刻交叉重复，不据此声称速度提升。

## 复现

    cargo +1.85.1 build --release --offline --locked --features f32-training-banks --manifest-path src/cpu/Cargo.toml --bin riverline-independent
    node benchmarks/hu_wide_turn_trial.mjs <exe> <registered-case.json> dcfr-fused
    python -B benchmarks/compare_turn_policy_precision.py <f64-turn.tsv> <f32-turn.tsv>
    python -B tests/oracle/wide_turn_snapshot.py <f32-turn.tsv>

本轮不修改原产品、默认安装包或 GitHub。下一轮的三街分片直接以 f32 持久训练表计预算，不再以 f64 全驻留为目标；f64 保留为对照和独立验证精度。
