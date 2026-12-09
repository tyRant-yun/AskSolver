# HU 产品入口切换

2026-12-10。正式入口：`/solver/real`（HU 研究）与 `/play`（练习）。旧工作台壳、旧课程入口和旧 CFR 浏览按钮不再进入产品包；其余历史实现仍留源码或 Git 历史，供单独接续。旧研究 URL 保留原查询参数，牌谱 URL 继续进入新版手牌记录。业务数据、已有牌谱、策略文件和 Git 标签均不删除。

没有本机 HU 新候选表时默认开翻后配置，避免调用旧翻前表；只有无 Limp 时自动使用无 Limp 参考。旧数据接口保留兼容调用，不进入默认研究路径。不发布本机数据。

验收：`npm run build`、`npm run components:check`、`node --import tsx --test tests/game/study-routing.test.ts`。浏览器分别检查干净环境入口（`scripts/smoke-hu-product-entry.cjs`）、真实翻前（`scripts/smoke-hu-preflop-v1.cjs`）与真实翻后（`scripts/smoke-fisher-hu.cjs`）。这不是全套历史测试通过；复杂转牌归因、全量翻牌解和原有两项回归门仍留待后续。