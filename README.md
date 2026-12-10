# Riverline 自研 Solver

HU 德州扑克解算内核的独立实现。当前是研发预览，不是桌面版的替换组件。

- **CPU**：支持有界河牌树的参考 CFR、质量停止、策略/EV TSV；已有转牌至河牌的建树、固定策略 EV 和最佳响应。未实现通用翻牌/转牌求解和产品查询协议替代。
- **CUDA**：已在真机校验终局计算、迭代更新及一棵六节点河牌树的一轮更新；尚不是通用 GPU solver。
- **复验**：[Benchmark](benchmarks/README.md) · [研究结果与发布迁移闸门](benchmarks/RESEARCH-RESULTS.md) · [架构](docs/research/architecture.md) · [来源边界](docs/research/source-provenance.md)。

```powershell
cargo +1.85.1 test --offline --locked
cargo +1.85.1 test --offline --locked --manifest-path src/cpu/Cargo.toml
python -B benchmarks/verify.py
cargo +1.85.1 build --offline --locked --release --manifest-path src/cpu/Cargo.toml --bin river-export
python -B benchmarks/new_river_pilot.py src/cpu/target/release/river-export.exe
```

桌面 V1 仍使用单独构建的旧版 CPU 组件。旧线冻结点：[生产集成历史 c445d67](https://github.com/tyRant-yun/riverline-solver/tree/c445d67e9d8a3dcce14625a89f0fe2eeb7e5fd34)，不等于 V1 安装包所需的精确对应源码。旧引擎仅以外部 CLI 作为可选比对基准，不是本分支的编译/运行依赖。新分支的仓库级许可证及发布授权仍需单独确认；不要把旧依赖的许可证误当成新代码的许可。
