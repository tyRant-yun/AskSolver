# Riverline 换电脑接续｜2026-12-09

这是开发快照，不是发行版。三个仓库使用同名分支 `handoff/riverline-2026-12-09`，彼此并列放置。不要用各仓的 `main` 替代此快照。

```sh
git clone -b handoff/riverline-2026-12-09 https://github.com/tyRant-yun/poker_coach.git
git clone -b handoff/riverline-2026-12-09 https://github.com/tyRant-yun/riverline-solver.git
git clone -b handoff/riverline-2026-12-09 https://github.com/tyRant-yun/riverline-bot.git
```

如果本机已有同名目录，在新父目录克隆，避免覆盖原改动。克隆后的身份：

| 仓库 | 身份和用途 |
| --- | --- |
| 产品 | 本分支保留本地 `624afb9`、CPU 产品提交 `00bf4a0`，以及 GitHub 文档基线 `9a029aa`；另存源电脑尚未提交的研究工作台与查询适配。 |
| Solver | `2b5ab132af8bd1a4ec2d4a75ed477c1033f862eb`，包含原生常驻查询与实验锁定；**当前产品仍固定** `d6e762e68ec633c48ee3125e507f04e2be03baa8`，可从同一历史中检出，勿用源仓 HEAD 直接替换产品组件。 |
| Bot | `85644caf378cbfa767b6b6967e26fa2cd8dfe345`，保留职责说明；产品固定的多个历史版本仍按 `components.lock.json`。 |

## 先看什么、先做什么

1. [产品决策与问题记录](../../design/solver-product-decisions-2026-12-09.md)：设计理由、已修正的问题和未验收的边界。
2. [新版研究工作台原型](../../prototypes/study-workbench-next-20261209/index.html)：克隆后在本机直接打开，不需要安装。不使用真实 Solver，所有输出是演示数据；之前没有完成浏览器视觉或完整交互验收。[当前覆盖清单](../../prototypes/study-workbench-next-20261209/README.md)记录证据。
3. [Solver 提升收尾](../../task-packs/solver-enablement-closeout-2026-12-09.md)和[产品查询适配](../../task-packs/solver-query-product-adapter-2026-12-09.md)：适配代码已保存，产品锁和正式构建没有切换；源端已有小例子重开验证，不等于真实产品验收。分块报告尚未接产品调用。下一步先固定并构建经过审阅的组件，用现有解走打开、切节点、报告和保存重开，不先重算大树或启用实验 GPU、锁定及自动尺度。
4. 运行真实产品按[运行文档](../../running.md)准备 Node 24+、Python/PokerKit 及固定 Rust 工具链；可先在产品根运行 `node scripts/components-check.mjs`。复用本机环境需要重新安装依赖和构建，不能搬旧机二进制套用。Windows 下真实产品与演示原型是不同入口，勿用原型验证性能。

## 不在 GitHub 的内容

此快照仅保存代码与文本资料，不含第三方参考图、截图、用户牌谱与数据库、原始 CFR、已保存的 Solver 原件、未公开策略资产、依赖、密钥和构建产物。留在旧机的参考图不影响打开新版演示原型，但逐图验收仍需参考材料。需要复现真实研究或特定跑分时，按[迁移说明](../../handoff-2026-12-04.md)单独带走有权限的数据和固定输入；没有这些资产时用小算例接续，不用演示替代验收。
