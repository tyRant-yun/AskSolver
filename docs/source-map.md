# 源码地图

从要改变的用户行为出发。先确定是[公开桌面版还是源码工作台](current-status.md)，按行找入口。测试列用于定位覆盖范围，执行前先看[验证说明](validation.md)。

| 用户任务 | 页面或入口 | 实现与边界 | 检查位置 |
| --- | --- | --- | --- |
| 启动与切换页面 | [React 路由](../src/main.tsx) · [桌面布局](../src/app/ProductShell.tsx) | [本地 Node 服务](../runtime/server.ts) · [正式桌面业务入口](../runtime/go-host-entry.ts) · [正式 Go/CEF 宿主](../desktop/go/host/README.md) | [浏览器旅程](../tests/journeys/) |
| 输入范围与行动树 | [StudyEditor](../src/modules/analysis/StudyEditor.tsx) | [研究输入](../src/modules/analysis/study-draft.ts) · [研究校验](../runtime/analysis/study-validation.ts) | [研究域](../tests/solver/study-domain.test.ts) |
| CPU 预检、训练与保存 | [CompactTrial](../src/modules/analysis/CompactTrial.tsx) | [CPU 适配](../src/modules/analysis/cpu-adapter.ts) · [CPU Study](../runtime/engines/cpu-study.ts) · [原生合同](../contracts/solver/compact-worker.json) | [CPU 研究](../tests/solver/cpu-study.test.ts) |
| GPU 运行态与读取 | [ResidentFlopPanel](../src/modules/analysis/ResidentFlopPanel.tsx) | [桌面桥接](../runtime/desktop-resident.ts) · [GPU 适配](../runtime/engines/resident-adapter.ts) · [原生合同](../contracts/solver/resident-worker.json) | [桌面联动](../tests/solver/desktop-resident.test.ts) |
| 矩阵、报告和行动线 | [RealAnalysisPage](../src/modules/analysis/RealAnalysisPage.tsx) | [查询会话](../runtime/engines/query-session.ts) · [研究读取](../runtime/engines/study-bundle-reader.ts) | [Study 合同](../tests/solver/study-bundle-contract.test.ts) |
| 管理、导出、恢复研究 | [StudyFiles](../src/modules/analysis/StudyFiles.tsx) | [归档工作区](../src/modules/analysis/ArchiveWorkspace.tsx) · [研究目录](../runtime/analysis/study-catalog.ts) | [研究库](../tests/solver/study-library.test.ts) |
| 练习与对手 | [前端模块](../src/modules/) | [牌局](../runtime/game/) · [对手](../runtime/bots/) · [版本锁](../components.lock.json) | [规则](../tests/game/) |
| 安装与更新 | [DesktopUpdates](../src/app/DesktopUpdates.tsx) | [DesktopV1 Go 更新器](../desktop/go/launcher/updates/service_windows.go) · [签名及启动/激活合同](../desktop/go/launcher/README.md) · [正式构建入口](../desktop/go/candidate/README.md) | [更新与回退](windows-release-updates.md) |
| 官网与搜索入口 | [页面数据](../scripts/site/content.mjs) · [双语指南](../scripts/site/guides.mjs) | [生成器](../scripts/site/build.mjs) · [发布目录](../site/) · [AI 索引](../llms.txt) | [站点检查](../scripts/check-release-site.mjs) |

## 其他目录

- [contracts](../contracts/)、[config](../config/)、[engines](../engines/) 保存合同、启动配置和固定快照。检查脚本见 [components-check.mjs](../scripts/components-check.mjs)。
- [public](../public/) 随产品客户端构建。[site](../site/) 通过 GitHub Pages 单独发布。两处资源的版本各自维护。
- [benchmarks](../benchmarks/solver/README.md) 保存数值夹具。[research](../research/pio_cfr/) 为研究工具，结果需核对输入与验收边界。
- [任务记录](task-packs/README.md)、[旧原型与恢复索引](archive/2026-12-27-retirement.md)和[归档](archive/README.md)用于追溯。先读[当前入口](README.md)，再查相关历史。

[启动源码](../CONTRIBUTING.md) · [架构](architecture.md) · [产品、Solver 和 Bot 的职责](repository-boundaries.md)
