# Win64 发布的产品基线

DesktopV1 的正式入口是随包 CEF 的 Win32 窗口。候选验收使用真实安装包、稳定入口和独立工作区。下文浏览器、旧启动器及旧版附件流程仅适用于对应的历史版本。 参见 [DesktopV1 构建和分发](../desktop/go/candidate/README.md)。

## 先更新产品，再打包

1. **唯一产品仓：** [tyRant-yun/AskSolver](https://github.com/tyRant-yun/AskSolver)，路径随设备而异。先查[产品工作台接续基线](workbench-baseline.md)，核对真实远端和分支。出包前以用户正在验收的研究与练习界面为准；不能用 GitHub 上某个旧提交、其他工作树或独立求解 QA 界面代替。如果该工作区有未提交修改，先在隔离工作树审计并固定要发布的产品源；不要直接对含本机数据或实验的工作区打包。
2. **先验收并同步 `main`：** 把研究与练习的产品基线和 Solver 接入分别提交，确认前端未被适配层覆盖。用真实浏览器打开 `/solver/real` 与 `/play`，核对研究三栏、组合矩阵、范围与行动树编辑、当前练习桌。对固定小样本检查三街带加注、河牌查询、取消无产物及保存后重开。确认后及时把验收过的提交快进到 GitHub `main`，记录完整 SHA。不要为这一步追加宽树或 GPU 试验。
3. **从干净的精确提交打包：** 正式候选只从刚验证的 GitHub `main` 构建。当前 Windows 签名更新发行以[发布与回退流程](windows-release-updates.md#发布流程)为权威入口，使用 `desktop/pack-compact-trial.ps1` 打包已核验的暂存负载；按[桌面求解器升级](desktop-solver-upgrades.md)核对独立 CPU/GPU worker pin 和实际构建记录。候选须记录产品提交、UI 源码树、原生引擎提交及文件哈希，不能凭最新 Core HEAD 或旧候选推断身份。
   旧 `desktop/build-independent-cpu.ps1 -ExpectedProductCommit <sha> -OriginalProductCandidate` 属于独立 CPU 候选的历史打包路径，仍可用于追溯旧产物，不作为当前签名发行入口。
4. **再验实际 EXE：** 在干净 Windows 上用本次 EXE 重跑研究和练习的页面验收，并验证求解、取消、存档重开。发布号、EXE 哈希、产品与引擎提交、实际验收范围都要可核对。随 EXE 的入门解库必须用构建中的同一引擎从原创样例生成，并在干净工作区打开；安装程序不得覆盖用户研究。旧公开文件不原地替换；有修复就发新版本，完整下载校验后再更新官网，并归档旧说明。
5. **验证签名更新后发布正式版。** 同一标签的草稿必须附上 `Riverline-win-x64.ticket` 和 `Riverline-win-x64.zip`。先完成[签名、附件校验和升级回退验收](windows-release-updates.md#发布流程)，再公开 Release。缺少有效签名附件或兼容性证据时保留草稿。

新版本从产品仓发布，旧包保留[原始下载与验证记录](site-release.md)。不把未授权工作区、真实牌谱或私有范围输入打进包。Solver 输出交换规格见[中立研究格式](solver-study-interchange-v1.md)。定义格式不等于已支持其他求解器的原生导入。

换设备或继续 CLI / MCP 工作前，先读[基线与换机接续](product-cli-mcp-handoff.md)。
