# Win64 发布的产品基线

Windows 正式发行只走 [DesktopV1 发布与回退流程](windows-release-updates.md)。使用随包 CEF 的单个安装 EXE。浏览器用于验证源码，成品验收使用真实安装包、稳定入口和独立工作区。

## 先更新产品，再打包

1. **核对产品仓。** 唯一产品仓为 [tyRant-yun/AskSolver](https://github.com/tyRant-yun/AskSolver)，路径随设备而异。先查[产品工作台接续基线](workbench-baseline.md)，核对真实远端和分支。出包前以用户正在验收的研究与练习界面为准；不能用 GitHub 上某个旧提交、其他工作树或独立求解 QA 界面代替。如果该工作区有未提交修改，先在隔离工作树审计并固定要发布的产品源；不要直接对含本机数据或实验的工作区打包。
2. **先验收并同步 `main`。** 把研究与练习的产品基线和 Solver 接入分别提交，确认前端未被适配层覆盖。用真实浏览器打开 `/solver/real` 与 `/play`，核对研究三栏、组合矩阵、范围与行动树编辑、当前练习桌。对固定小样本检查三街带加注、河牌查询、取消无产物及保存后重开。获授权后按[产品交付门禁](product-delivery.md)合入并回读 GitHub `main`，记录完整 SHA。不要为这一步追加宽树或 GPU 试验。
3. **从干净的精确提交打包。** 正式候选只从刚验证的 GitHub `main` 构建。按[桌面求解器升级](desktop-solver-upgrades.md)核对 CPU/GPU worker pin 和实际构建记录。按[候选构建说明](../desktop/go/candidate/README.md)运行 [build.ps1](../desktop/go/candidate/build.ps1)，记录产品提交、UI 源码树、原生引擎提交及文件哈希，不能凭最新 Core HEAD 或旧候选推断身份。
4. **再验实际 EXE。** 在干净 Windows 上用本次 EXE 重跑研究和练习的页面验收，并验证求解、取消、存档重开。发布号、EXE 哈希、产品与引擎提交、实际验收范围都要可核对。随 EXE 的入门解库必须用构建中的同一引擎从原创样例生成，并在干净工作区打开；安装程序不得覆盖用户研究。旧公开文件不原地替换。修复使用新版本，完整下载校验后再更新官网，并归档旧说明。
5. **核验同一批签发成品。** 按 [DesktopV1 清单](windows-release-updates.md)核对两份签名票据、完整包、适用增量及重建、技能包、校验清单和草稿实物。按[实机验收](field-acceptance.md)记录更新提示、全量和适用增量升级、重开、回退及研究和偏好的双向兼容。缺少证据或发布授权时保留草稿。发布后回读线上制品、[官网、双语 README 和公告](site-release.md)。

新版本从产品仓发布，旧包保留[原始下载与验证记录](site-release.md)。不把未授权工作区、真实牌谱或私有范围输入打进包。Solver 输出交换规格见[中立研究格式](solver-study-interchange-v1.md)。定义格式不等于已支持其他求解器的原生导入。

换设备或继续 CLI / MCP 工作前，先读[工作台基线](workbench-baseline.md)和[当前接入指南](../INSTALL-AGENT.md)。
