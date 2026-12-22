# 源码与验证入口

| 路径 | 开发入口 |
| --- | --- |
| `src/`、`public/` | [页面路由](../src/app/)加载工作台。根目录 [Vite 配置](../vite.config.ts)构建客户端，内置[快速入门](../public/quick-start/)由产品服务提供。 |
| `runtime/analysis/`、`runtime/engines/`、`runtime/game/`、`runtime/bots/` | [服务入口](../runtime/server.ts)连接作业、存档、规则和对手。真实 CPU 工作台流程见[集成检查](../tests/solver/independent-original-workbench.smoke.test.mjs)。 |
| `contracts/`、`config/`、`engines/` | 跨进程合同、启动配置、固定组件快照和规则环境。[组件验收](../scripts/components-check.mjs)以[锁文件](../components.lock.json)核对快照。 |
| `desktop/`、`site/`、`scripts/site/` | [Windows 打包](../desktop/build-independent-cpu.ps1)和[静态站点发布](site-release.md)各有入口。版本和附带 worker 查看[发布基线](product-release-baseline.md)。 |
| `scripts/`、`tests/` | 安装、构建和检查入口汇总在 [package.json](../package.json)。`tests/journeys/` 验浏览器，`tests/solver/` 验求解/重开，`tests/mcp/` 验工具合同，按[验证指南](validation.md)选择套件。 |
| `benchmarks/`、`research/pio_cfr/` | [公开数值夹具](../benchmarks/solver/README.md)、数据来源与 [CFR 导入试验](../research/pio_cfr/)。先核对固定输入、接纳门及局限。 |
| `docs/design/`、`docs/prototypes/`、`docs/task-packs/`、`docs/archive/` | [当前设计和历史资料](README.md)。带日期的记录对应当时实现；[归档索引](archive/README.md)保留退出现役目录的证据入口。 |
| `.github/` | GitHub 的问题模板。 |

源码模式固定产品内的求解器快照。Windows 发布包另有原生 CPU 和可选 GPU worker 身份。需要验证发行路径时，从发布清单或实际包内读取标识，再按 [Windows 发布基线](product-release-baseline.md)对照。
