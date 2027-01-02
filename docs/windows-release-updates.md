# Windows 桌面更新与回退

## 现行通道 DesktopV1

[当前正式版 v0.6.1](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.6.1) 为 Windows 11 x64，序号 8。首装按[安装说明](site-release.md)校验带 CEF 的单个 EXE。重开入口为 `%LOCALAPPDATA%\AskSolver\DesktopV1\AskSolver.exe`，工作区在同目录的 `data`。更新前保存研究，在「更多 → 更新与恢复」检查更新，确认下载后正常关闭并重开。回退只切换应用版本，不能恢复用户数据。跨通道请保留旧工作区，手动安装。

<a id="发布流程"></a>

### 正式构建与核对

1. 从干净产品提交读取版本，核对[通道与版本规则](../desktop/go/launcher/identity.mjs)。DesktopV1 从 v0.4.0（序号 1）开始，v0.5.0（序号 2）起支持增量。核对同通道最高正式序号，分配更大的序号。按[构建说明](../desktop/go/candidate/README.md)准备环境，正式 [build.ps1](../desktop/go/candidate/build.ps1) 传 `-Sequence` 和 `-UpdatePublicKey`。不得复用首发序号或以首发的全量附件代替适用增量。
2. 由授权负责人按[启动器签发流程](../desktop/go/launcher/README.md)签发。用正式公钥执行 [desktop-release.mjs](../desktop/desktop-release.mjs) 的 `verify`，逐项核对通道、标签、递增序号、提交、ZIP 和 EXE 的字节数与 SHA-256、票据及内嵌内容。再用同一提交、`-Sequence` 和 `-PublicKey` 执行 [assemble.ps1](../desktop/go/candidate/assemble.ps1)。演练签名不能分发，项目更新票据与 Windows Authenticode 分开核对。
3. 草稿须包含 `AskSolver-<版本>-win-x64.exe`、`AskSolver-desktop-win-x64.zip`、`AskSolver-desktop-win-x64.ticket`、`AskSolver-desktop-win-x64.installers.ticket`、`asksolver-research-<版本>.zip` 和 `SHA256.txt`。用同版源码逐文件核对随包 Skill 和独立 ZIP。清单覆盖前五件，更新票据覆盖完整包。
4. 适用增量时核对前版原始签名 ZIP，使用同一脚本的 `delta` 与 `verify-delta` 验证差分及重建。另附 `AskSolver-desktop-win-x64.from-<基线 ZIP SHA-256>.delta`、对应的 `.delta.ticket` 和 `SHA256.delta.txt`，保留完整 ZIP 与票据。v0.6.1 共九件，只有匹配的 v0.6.0 基线可用该增量。
5. 在独立工作区用签发成品验证旧版提示、完整升级、适用增量、重开及回退，双向检查研究和偏好。按[实机验收](field-acceptance.md)记录实际路径。核对 Release 草稿附件、摘要和同批次证据，缺项或无发布授权时保留草稿。发布后回读线上制品，按[官网发布流程](site-release.md)核对官网、双语 README 和公告。

[旧通道发行记录](archive/windows-release-legacy.md)仅供追溯。旧脚本、双 EXE、旧票据和历史例外均不适用于 DesktopV1。
