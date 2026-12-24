# 产品工作台接续基线

研究接入详见 [AI 安装](../INSTALL-AGENT.md)、[研究服务](research-agent.md) 和 [当前产品发布门禁](product-release-baseline.md)。

## 三个身份不要混用

- **源码与集成**：产品仓已更名为 [tyRant-yun/AskSolver](https://github.com/tyRant-yun/AskSolver)。以实时 `origin/main` 为起点。先核对远端与工作树状态，再检查拟验收的 PR 头提交和实际服务的构建信息。旧目录名、设计样稿和 Solver 的 HEAD 均不能表明产品版本。
- **浏览器验收**：读取该地址的 `/build.json`，同时记录 `productCommit`、`uiTree`、`dirty`。源码身份缺失、工作树不干净、预期提交不一致，或缺少已接受行为时，不把该构建当作正式基线。必须打开真实的 `/solver/real` 和 `/play`；临时数据页不计验收。
- **公网发布**：[官网和分发](site-release.md)与构建分开验收。正式版、预览版和更新附件统一由 [AskSolver Releases](https://github.com/tyRant-yun/AskSolver/releases) 分发。Preview 2 和 3 保留原站快照提交。出包流程见 [产品发布门禁](product-release-baseline.md)。

## 研究工作台接续

- [PR #27](https://github.com/tyRant-yun/AskSolver/pull/27) 合入双布局，[PR #30](https://github.com/tyRant-yun/AskSolver/pull/30) 合入 GPU 工作台、并行 CPU 和 Study v1 适配。保留产品功能，不以单独的设计预览覆盖产品。配置页、CPU、GPU 和 Study 档案入口共用研究导航。
- 验收必须包括普通研究页、「打开研究」中的本机离线解库及 GPU 的「更多 → 打开整树研究档」。检查顶部和左侧布局、刷新后历史菜单、从已走过的节点直接换线与重选牌、窄屏组合区。核对读数时同时确认可见界面，单独检查 API 或源码树不足以确认入口使用了新版组件。
- CPU 后续切换见 [候选与回退流程](cpu-switch.md)。研究档由 Study 读写器打开，不依赖选中的求解进程。

## 组合卡与 GPU Full 预检回归

改动组合卡、行动线布局、GPU Full 准入或预检展示时，在隔离目录运行定向浏览器检查。用已安装的可信桌面载荷提供真实 CPU、GPU 和研究档组件。当前候选的前端须在干净工作树以 `VITE_COMPACT_TRIAL=1` 构建。

```powershell
npm run e2e:combo-full-preflight -- $InstalledPayload $FrontendBuild
node --import tsx --test tests/solver/resident-full.test.ts
```

浏览器检查以四轮小样本生成真实存档，验证两种行动线、短窗口、12／6／4 张组合卡边界，以及选中组合的完整行动表。GPU 只预检，使用正常预算证明 Full 可进入，并用 1 MiB 预算验证显存不足时仍显示五项资源且禁止开始。单元门覆盖五种资源的等值与超限边界，无需耗尽机器资源。

## 历史证据：2026-12-13 回退复盘

以下记录当时的工作树及档案边界，不作为当前功能与接入状态。当前能力、组件 pin 与实际运行身份看[版本证据](current-status.md)。

原远端 main `cd52006` 缺少已经做过的牌力对照满高色条和细手牌分类，本轮重新接回。已验收的旧修复不能仅靠存在于本机工作树：合入前逐项核对，保留出处或说明替代实现，实际浏览器点通后再合入，并同步这里的范围。PR/合并后读取远端 main SHA 核对，不用旧的本地跟踪引用给出已上线结论。

矩阵高度、全目录离线解库和条件 GPU 详情仍有实验分支依赖；本轮不把它们与 UI 修复一起强合，也不把不完整存档或私有范围带入产品主线。已有结果若只提供条件范围、没有逐手权益或 EV，应展示可用范围和缺失原因，不填零或把图表的空状态误称为无范围。正式 GPU 派单与发布继续单独验收。

## 历史证据：旧版 resident FP32 研究存档

当时正式工作台只读支持已验收的 resident FP32 回放 v1（固定 8h7d2c、HU 10bb 3bet、三街、256 轮）。它不表示已接入可自由配置的实时 GPU 求解器。将每份完整存档放在运行目录的 solutions 下一级，或设置 RIVERLINE_SOLVER_LIBRARY_DIR 指向解库目录，重启后在「打开研究」查看。每份存档通过标记、清单、索引及策略分片的校验后才登记；不支持的版本或坏包不会作为有效解打开。

两方范围和策略按真实行动及发牌重建；河牌权益按相容的对手到达范围计算。该旧回放格式的逐手 EV 和翻牌、转牌权益当时不可用，不填零。产品仓只含适配器和测试，不包含研究存档或私有范围。
