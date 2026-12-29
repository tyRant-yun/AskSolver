# Policy v1 首发记录（v0.3.9 已撤回）

现行发布按 [DesktopV1 流程](../docs/windows-release-updates.md)执行。保留旧工作区，不沿用此处的打包和签发命令。

<details>
<summary>展开历史步骤（仅供追溯）</summary>

在干净的最终 Product 提交上运行。桌面默认目录、互斥锁、凭据发现和研究技能均使用同一通道。新通道为 `asksolver/tyRant-yun/AskSolver/win-x64/policy/1`，用户目录为 %LOCALAPPDATA%\AskSolver\PolicyV1，应用和更新锁分别为 Local\AskSolver.PolicyV1 与 Local\AskSolver.PolicyV1.Update。旧数据、旧安装器和旧通道保持原样。禁止附加 Riverline-win-x64.*、创建旧入口别名或复制旧用户目录。

## 一次构建

需要 Windows x64、PowerShell 7、Node 24 与仓库依赖、.NET Framework x64 csc、Chrome（生成图标）、已审查的更新公钥。WebView 目录须包含 pack-compact-trial.ps1 校验的 Core 和 WinForms DLL、Loader、SDK 许可和 webview2-runtime-x64.exe。使用已固定的 Compact 和 Resident 输入，详见 [离线依赖](preflight-policy-stage.md)。有完全匹配的 Compact 可复用它。首发从全新暂存目录运行 prepare-trial，不用 UpdateCode。所有路径取绝对路径，在仓库外放输出，Build 为已有空目录，Out 必须不存在。

```powershell
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true # PowerShell 7.4+
$v=(Get-Content package.json -Raw | ConvertFrom-Json).version
# 仅缺 Compact 时运行下一行
& ./desktop/stage-compact-trial.ps1 -SolverSource $Core -StageRoot $CompactStage -ArchiveDirectory $Archives
& ./desktop/prepare-trial.ps1 -Stage $Stage -Compact "$CompactStage/compact" -ResidentSolverSource $Core
& ./desktop/pack-compact-trial.ps1 -Stage $Stage -WebViewFiles $WebViewFiles -UpdatePublicKey $Public -UpdateSequence 1 -OutputFile "$Build/AskSolver-$v-win-x64.exe" -OfflineOutputFile "$Build/AskSolver-$v-win-x64-offline.exe"
```

标准包用于已有可用 WebView2 Runtime 的机器。缺少 Runtime 时用离线包，它额外内嵌固定的运行库安装程序。只有标准包的原始 ZIP 用于应用内更新。暂存清单 policy-files.json 核对构建产物，不代表交互验收。序号 1 在本地核对公告与更新公钥隔离及已审查的 SPKI，不要求网络回读、升级收据或模拟前驱。

## 离线签发

由受保护的签名器启动第一条命令，将 PEM 字节写入子进程匿名 stdin 后关闭管道。不要把私钥文本放进参数、日志、环境变量或临时文件。已有的密钥路径接口仍可将单独的减号替换为路径。验签只需公钥。

```powershell
node desktop/update-release.mjs sign-first - 1 $Out "v$v" "$Stage/AskSolver-policy-win-x64.zip" "$Stage/ReleasePin.cs"
node desktop/update-release.mjs verify-first $Public 1 $Out "v$v"
```

签发复用 $Stage 内的 AskSolver-standard.exe、AskSolver-offline.exe、ZIP、ZIP.build.json 和 ReleasePin.cs。仅分发新目录中的两个带版本号的 EXE、AskSolver-policy-win-x64.zip、同名前缀的 .ticket 和 .installers.ticket。前一张 RSA-SHA256 票据供更新器验证 ZIP，后一张独立绑定两个 EXE 的文件名和摘要、提交、通道、序号、版本及 ZIP 摘要。它们不提供 Windows Authenticode 身份。验签输出的 productCommit 应与最终构建提交完全一致。签发中断时弃用不完整的输出目录，使用新目录重试，可保留同一份未变的构建。首发命令不查询远端，发布方须确保序号 1 只使用一次。

## 同代后续更新

从序号 2 起使用原 sign 和 verify，按此前要求提供历史和最近同通道稳定版的签名 ZIP、票据及版本。历史选择忽略旧通道附件，增量仅在能节省字节时生成，客户端重建后再核对完整 ZIP。保留启动探测、回退与最高序号记录。verify-product-publication.mjs 是有前驱的生命周期检查，不用于首发。

</details>
