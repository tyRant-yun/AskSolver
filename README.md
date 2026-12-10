# Riverline 独立 Solver 内核
这是独立本地仓，尚未接产品、没有远程地址。没有引入旧 Rust 实现、锁定文件、牌力表或 CUDA 核心。同机旧 CPU/CUDA 只作黑盒对照。这里初始代码只有原创牌面解析、组合编码和七张牌摊牌评分的小起点，不能解算。
 
- 项目与验收：[总任务与交接](docs/CODEX-PLAN.md)
- 录入任务：[01 调研](docs/01-research.md)、[02 CPU 与正确性](docs/02-cpu-oracle.md)、[03 CUDA 与资源调度](docs/03-cuda.md)、[04 Benchmark](docs/04-benchmark.md)
- 编译检查：`cargo +1.85.1 test --offline --locked`。
- 开源源码可以直接阅读；参考边界和各项目入口见 [开源对照](docs/OPEN-IMPLEMENTATIONS.md)。不把上游实现带进新构建。暂不选取仓库级公开授权、不发布、不把旧包连带进来。采用公开数学文献与官方工具链文档；任何新依赖须记录许可与来源。独立开发和第三方许可清单是证据，不是自动完成权利审查。

