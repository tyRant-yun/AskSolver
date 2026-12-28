# Windows 桌面更新与回退

## 现行通道 DesktopV1

[当前正式版 v0.5.3](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.5.3) 为 Windows 11 x64，序号 5。首装按[安装说明](site-release.md)校验带 CEF 的单个 EXE。重开入口为 `%LOCALAPPDATA%\AskSolver\DesktopV1\AskSolver.exe`，工作区在同目录的 `data`。更新前保存研究，在「更多 → 更新与恢复」检查更新，确认下载后正常关闭并重开。回退只切换应用版本，不能恢复用户数据。跨通道请保留旧工作区，手动安装。

### 正式构建与核对

1. 从干净产品提交读取版本，核对[通道与版本规则](../desktop/go/launcher/identity.mjs)。DesktopV1 从 v0.4.0（序号 1）开始，v0.5.0（序号 2）起支持增量。核对同通道最高正式序号，分配更大的序号。按[构建说明](../desktop/go/candidate/README.md)准备环境，正式 [build.ps1](../desktop/go/candidate/build.ps1) 传 `-Sequence` 和 `-UpdatePublicKey`。首发示例中的版本、序号、附件数量和仅全量的说明只适用于首版。
2. 由授权负责人按[启动器签发流程](../desktop/go/launcher/README.md)签发。用正式公钥执行 [desktop-release.mjs](../desktop/desktop-release.mjs) 的 `verify`，逐项核对通道、标签、递增序号、提交、ZIP 和 EXE 的字节数与 SHA-256、票据及内嵌内容。再用同一提交、`-Sequence` 和 `-PublicKey` 执行 [assemble.ps1](../desktop/go/candidate/assemble.ps1)。演练签名不能分发，项目更新票据与 Windows Authenticode 分开核对。
3. 草稿须包含 `AskSolver-<版本>-win-x64.exe`、`AskSolver-desktop-win-x64.zip`、`AskSolver-desktop-win-x64.ticket`、`AskSolver-desktop-win-x64.installers.ticket`、`asksolver-research-<版本>.zip` 和 `SHA256.txt`。用同版源码逐文件核对随包 Skill 和独立 ZIP。清单覆盖前五件，更新票据覆盖完整包。
4. 适用增量时核对前版原始签名 ZIP，使用同一脚本的 `delta` 与 `verify-delta` 验证差分及重建。另附 `AskSolver-desktop-win-x64.from-<基线 ZIP SHA-256>.delta`、对应的 `.delta.ticket` 和 `SHA256.delta.txt`，保留完整 ZIP 与票据。v0.5.3 共九件，只有匹配的 v0.5.2 基线可用该增量。
5. 在独立工作区用签发成品验证旧版提示、完整升级、适用增量、重开及回退，双向检查研究和偏好。按[实机验收](field-acceptance.md)记录实际路径。核对 Release 草稿附件、摘要和同批次证据，缺项或无发布授权时保留草稿。发布后回读线上制品，按[官网发布流程](site-release.md)核对官网、双语 README 和公告。

下文保留旧通道的历史资料。WebView2、双 EXE、`Riverline-win-x64` 附件和旧脚本均不适用于 DesktopV1。

<details>
<summary>展开历史流程（仅供追溯）</summary>

## 历史通道记录（v0.3.9 已撤回）

本版从 [Policy v1 首发](../desktop/policy-first-release.md) 开始，序号 1。当时提供标准和离线 EXE，均已撤回。两者均使用 WebView2。工作台、研究授权、更新与偏好按新通道隔离，数据根目录为 %LOCALAPPDATA%\AskSolver\PolicyV1。旧目录保留，应用不自动导入。

首发分发两个 EXE、完整更新 ZIP、更新票据、安装包签名摘要、研究技能和 SHA256.txt。没有同通道前驱，本版不生成增量或前驱升级回执。本次首发免除交互验收，不声称安装和升级验证已完成。后文 cpu-s3/1、Riverline-win-x64 和 RLP 的说明用于追溯历史版本，后续 Policy v1 更新使用新通道标识和附件名。

适用于 `desktop/pack-compact-trial.ps1` 的 Windows x64 客户端。新的自动更新通道由公开仓库 [tyRant-yun/AskSolver](https://github.com/tyRant-yun/AskSolver/releases) 分发。浏览器样稿、旧试用包和 Preview 4 都没有此更新能力。首次需手动安装带更新公钥的完整客户端。首次启用的客户端从序号 1 开始。

## 用户操作

- 打开研究配置后，桌面进程在后台查询最近的公开发行版，预览通道包括预发行版。使用 [GitHub Releases 列表接口](https://docs.github.com/en/rest/releases/releases#list-releases)。最多查看 15 项，向其中最新的 4 个带更新文件的版本请求签名清单。无需 GitHub 登录。检查时发送标准 HTTPS 请求和固定客户端标识，不附带工作区内容。
- 出现提示后可选择「稍后」，也可查看版本、下载大小并确认下载。程序不会自动退出。下载完成后正常关闭，**下次启动同一个外层 EXE** 时尝试新版。
- 在研究配置页的「更多」中可手动检查、切换自动检查、安排回退。关闭自动检查后仍可手动检查。无网络时可启动本地程序、使用本地求解和已保存研究。WebView2 的只允许本机请求规则保持不变。
- 启动验证失败时保留旧版本。工作期间服务异常退出时提示用户，关闭窗口后启动器尝试恢复。未保存的内存状态无法由版本回退恢复。单个求解报错、取消计算或网络故障不会触发应用回退。

## 数据边界

更新目录为 `%LOCALAPPDATA%\AskSolver\CpuS3Trial\updates-v1`，解压目录为同级 `versions`。独立研究库仍使用原有的 `independent-original-hu-cpu-desktop`。更新器不复制、替换、恢复或清理真实研究库、导出、手牌记录和 WebView 用户资料。

新版先在随机隔离工作区启动，等待 WebView 报告配置面板已经挂载，再进入真实工作区。候选包需要通过签名、版本序号、长度、SHA-256、归档路径及解压清单校验。当前版与前一版使用签名票据，离线时同样验证。新发布的版本序号必须超过本机记录。失败版本不自动循环安装，修复需要更高序号。安装过程中断后保留原版本选择或完整的新选择。保留内置版兜底。应用退出或系统断电可能留下孤立文件，启动器只自动回收符合命名规则的临时下载文件和已识别的过期版本，不递归清空用户目录。

**兼容约束**　签名标识 `riverline/tyRant-yun/riverline/win-x64/cpu-s3/1` 只允许双向兼容现有数据、可以回退的版本。签名者必须确认旧版本能打开新版写入的研究、草稿和工作区。无法仅凭文件签名推导兼容性。不可逆迁移、跨数据代次、公钥更换或更新器本体变更均需单独的安装和迁移流程，禁止直接沿用此标识发布。

### GPU 原始策略源与完整研究

GPU 新生成的 RLP 是绑定求解器构建身份的原始策略源，不等同于已登记的完整研究档。它可以在新版工作台读取、续做固定策略研究；v0.3.3 无法直接读取新构建生成的 RLP，其他旧版本也不保证支持，但回退不会删除或改写它。已有旧版本原始策略保持原有打开能力。回退之前，在研究库选择「生成完整研究」，将策略源转换成可验证的 S3 Full，旧版即可读取完整研究。转换使用 CPU 固定策略求值和归档，不重新训练，也不删除 RLP；大树转换可能增加数 GiB 磁盘开销及 CPU 时间。失败不登记完成研究，仍可保留原策略等待重试。支持 Direct Full 的新 DCFR 求解默认直接保存完整研究，不额外保存 RLP。

以上不豁免原来的已完成研究、草稿与工作区双向兼容门禁；发布时应同时公开这项原始策略限制。

## 发布流程

先读[按真实改动风险选择发布门禁](release-impact-tiers.md)：静态材料不出二进制；普通小补丁也只有在实际源和相邻签名 ZIP 的受保护输入不变、受影响行为证据完整时才可省去重复运输 Sandbox。未知与关键路径一律完整验收，不按版本号或手工声明决定。

### 先检测升级验收机，不先跑大构建

在重型构建/求解器打包前，准备正式 WebView2 SDK 目录，使用 PowerShell 7 运行：

```powershell
./desktop/test-release-environment.ps1 -WebViewFiles $WebViewFiles -EvidenceDirectory (Join-Path $Evidence "platform-preflight")
```

这是独立平台探针，不启动 AskSolver、不安装 runtime、不访问网络、不接触已有工作区。脚本校验正式 SDK 的三个 SHA256，然后用与正式验收相同的全新 4GiB 断网 Windows Sandbox，在独立进程中实际调用无显式 runtime 路径的 SDK 探测、创建 WebView2 控件并加载本地 HTML。只接受三项有序证据和退出码 0。记录 SDK/探针指纹、guest OS/注册信息/runtime 目录/空闲磁盘、原始阶段与 HRESULT；未完成或超时属于 UNKNOWN_ENVIRONMENT；SDK 默认调用明确失败属于 BLOCKED_ENVIRONMENT。两者停止重型发布，不标记产品失败或通过。READY_EXISTING_RUNTIME 仅确认默认 runtime 在该次 guest 可用，不证明零 runtime 安装、正式产品启动、升级、回退或未来另一 guest 健康。

默认 SDK 路径失败时，不以注册信息、文件存在、显式 Fixed Version 路径或 host 的结果代替 guest 默认路径。排查 guest 的 Evergreen 注册/权限或选择受控测试环境；当前策略不自动尝试安装或降级（已有较新 runtime 时无收益）。独立探针/SDK 加载本身异常为 UNKNOWN_ENVIRONMENT，不误归类为已有 Runtime 的损坏。任何环境覆盖均不接受；探针不修改 Windows 配置。

**两条门禁不互相替代**：

- **已有可用 Evergreen 的更新与使用门禁**：本节 preflight → 原 signed after-use lifecycle（默认标准/full 与 delta 各自 fresh Sandbox；仅真实相邻签名实包与源码共同证明 UI_PATCH 时，省去重复 full 运输，仍执行真实 delta 的旧解、Practice、两次冷启动、签名、版本和回退原约束）→ 原 publication verifier。READY 仅证明该 preflight guest，不能代替另一个 lifecycle guest 的任何断言；宿主机 READY 更不能代替 guest。旧启动器仍将所有 nonzero 状态视为失败。
- **零 Runtime 的首装门禁**：另用受控的、已证实没有可用 Runtime 且无遗留安装的 Windows VM，先记录默认 SDK 缺失，再运行实际离线发行 EXE 和固定 SHA 的安装器；记录真实退出、安装后独立默认 SDK 识别、正式产品编辑器到达及关闭后重启。安装器 exit 0、检测到注册、Fixed Version 显式目录均不是通过。用标准 EXE 验证缺失 Runtime 提示、清晰退出；不得用跳过安装或本机已装 Runtime 的路径冒充。首装门禁按影响范围重验（安装包、WebView 依赖、启动/恢复契约变更），原 signed-after-use verifier 不因此改写。当前候选尚未完成此实机首装验收。正式 lifecycle 也会独立执行一次前置探测，使用新的 evidence sibling；同一环境早期探测不等于当前 guest 的最终验收。遇环境阻塞不要重算/重签。


发布命令需单独获得授权。更新签名验证更新附件，完整 EXE 的 Windows 发布者签名由单独流程负责。

每个新发行候选的标准载荷与更新 ZIP 必须含项目 `LICENSE`、`LICENSE-SCOPE.md`、`CORRESPONDING-SOURCE.md` 和 Skill 自带的许可。`desktop/source-license.mjs` 从实际构建与 worker 清单生成固定源码/构建指引，打包前再次验证，浏览器验收回执绑定这些文件的 SHA-256；分发包需保留第三方原许可。旧发行记录不改写。

**正式版必须可被更新器发现。** 从下一次 Windows 正式发行起，每个 `vX.Y.Z` Release 都必须在同一标签附上 `Riverline-win-x64.ticket` 和 `Riverline-win-x64.zip`。保持上一版已信任的更新公钥与通道，并使用高于已发行客户端的更新序号。标准版和离线版 EXE 同时提供手动下载。签名附件或升级回退验收有缺口时保留草稿。

1. 发行负责人离线保存独立的 RSA 签名私钥，至少 3072 位。构建机只接收 SPKI PEM 公钥。私钥不得进入产品仓库、包、浏览器、服务或发行附件。
2. 通过产品原有验收门禁后，给原打包命令增加 `-UpdatePublicKey <公钥路径> -UpdateSequence <递增整数>`。两项同时省略时生成原来的离线试用版。完整 EXE 内嵌公钥和序号，另在暂存目录生成更新专用 ZIP、构建绑定记录和 ReleasePin.cs。不同版本必须使用同一公钥，且序号严格增加。
3. 将这三份产物转交受控签名环境。核对产品提交、Solver 固定提交、包散列和数据兼容性。从官方同通道发行记录独立确定紧邻的前一稳定标签 $PreviousTag；把该标签的原始标准 ZIP 与 ticket 下载到独立目录 $PreviousReleaseDir，不使用工作区自己重打的包。用下列命令产生完整附件及有收益的差分附件。输出目录必须不存在。签名脚本不访问网络。 签名前在有网络环境从官方仓库下载完整发行历史至本次发布证据目录（下列 `$Evidence` 为已准备的证据目录路径）。

```powershell
$ReleaseHistory = Join-Path $Evidence "release-history.json"
$HistoryJson = gh api --paginate --slurp "repos/tyRant-yun/AskSolver/releases?per_page=100"
if ($LASTEXITCODE -ne 0) { throw "Failed to retrieve official release history" }
[IO.File]::WriteAllText($ReleaseHistory, ($HistoryJson | Out-String), [Text.UTF8Encoding]::new($false))
```

不要用手工拼装的列表代替官方历史。签名、本地验证、草稿回读验证必须传入同一份完整历史；归档它和每次门禁记录中的 historySha256 与 previousStableTag。若无增量收益，门禁记录 no-savings；其他例外要求 reason 和 exception 证据。不能因网络下载失败而改称没有基线。

```powershell
node desktop/update-release.mjs sign $PrivatePem $Sequence $OutputFolder $ReleaseTag "$Stage/Riverline-win-x64.zip" "$Stage/ReleasePin.cs" $PreviousReleaseDir $PreviousTag $ReleaseHistory
```

签名命令也接受 `-` 作为私钥参数，从标准输入读取 PEM。使用 Windows 用户保护密钥时只在签名进程内存和管道中转换，不在磁盘写入明文。

4. 完整更新 ZIP 使用打包器的标准载荷。对正式版，先用已发行客户端信任的公钥校验签名附件。随后把签名输出、两个安装器及校验清单上传至同一版本的 GitHub Release 草稿，把草稿的实际更新附件下载到全新空目录并再次执行相同门禁。不要用签名输出目录代替下载目录，否则漏传的文件可能被本地副本掩盖。归档两次成功的 JSON 回执，核对基线、目标和附件大小。

```powershell
# Include field evidence for affected product journeys (see docs/field-acceptance.md).
# Reuse the signed candidate; never sign again after the lifecycle observation. The prior
# release directory must also contain its real published standard and offline EXEs.
$Lifecycle = Join-Path $Evidence "signed-after-use"
./desktop/test-release-lifecycle.ps1 -PublicPem $PublicPem -Sequence $Sequence -Assets $OutputFolder -Tag $ReleaseTag -PreviousReleaseDir $PreviousReleaseDir -PreviousTag $PreviousTag -History $ReleaseHistory -StandardExe $StandardExe -EvidenceDirectory $Lifecycle -WebViewFiles $WebViewFiles
node desktop/verify-product-publication.mjs $PublicPem $Sequence $OutputFolder $ReleaseTag $PreviousReleaseDir $PreviousTag $ReleaseHistory $FieldReceipt $StandardExe $Lifecycle
$Probe = Join-Path $env:TEMP ([Guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $Probe | Out-Null
gh release download $ReleaseTag --repo tyRant-yun/AskSolver --pattern 'Riverline-win-x64.*' --pattern ('AskSolver-'+$ReleaseTag.Substring(1)+'-win-x64.exe') --dir $Probe
$DraftExe = Join-Path $Probe ('AskSolver-'+$ReleaseTag.Substring(1)+'-win-x64.exe')
node desktop/verify-product-publication.mjs $PublicPem $Sequence $Probe $ReleaseTag $PreviousReleaseDir $PreviousTag $ReleaseHistory $FieldReceipt $DraftExe $Lifecycle
gh release view $ReleaseTag --repo tyRant-yun/AskSolver --json isDraft,assets
```

5. 在隔离环境中确认已支持此通道的旧版能发现更新提示、下载并启动新版。先用新版打开旧版写入的研究、草稿和工作区，再用新版写入这些数据，回退并用旧版打开。记录旧版、新版、更新序号和结果。签名校验、兼容性验收和草稿附件核对全部通过后，才可在已获发布授权的情况下公开正式版。公开后回下载验证，再更新官网与 README。

## 模块增量附件

先完成上面的数据兼容性核对。发布者可在签名命令最后加上一个已签名版本的附件目录。目录内必须有同一公钥、同一通道、更低序号的原始标准 ZIP 和票据。不要用解压后重新打包的文件代替。

```powershell
node desktop/update-release.mjs sign $PrivatePem $Sequence $OutputFolder $ReleaseTag "$Stage/Riverline-win-x64.zip" "$Stage/ReleasePin.cs" $PreviousReleaseDir $PreviousTag $ReleaseHistory
```

完整 ZIP 和 v1 票据始终保留。签名工具按 ZIP 内已经压缩的文件内容复用数据，输出各模块复用与发送字节数。新版本按更新协议校验完整 ZIP，最大 650 MiB。只有增量连同额外票据更小时，才同时生成 `Riverline-win-x64.delta`、`Riverline-win-x64.delta.ticket`。发布时将两者一起附在同一发行版中。任何相同 major 的正式版本（包括 0.3.3 → 0.3.4 和 0.3.x → 0.4.0）默认同发增量和完整包；门禁根据发行历史独立选出前一个正式标签，不允许跳过。只有首次正式发布、major 更替或官方前版缺失签名标准 ZIP/票据，才允许经审计使用例外。签名和验证都必须传入 `--no-compatible-base "明确说明原因及证据"` 和完整发行历史路径并留档；非首次发布的理由必须包含前版标签，人工核查正式标签记录，不接受以缺少本地副本为理由。该声明本身不证明远端没有基线。若前序基线有效但无节省，正常传基线，由门禁重算并记录 no-savings。边界测试：`node --test desktop/test-release-delta-gate.mjs`。

- 旧客户端继续下载完整包。新客户端仅在本地当前签名 ZIP 或启动器缓存的内置标准 ZIP 精确匹配时使用增量。新版外层启动器会按可用空间缓存一份 `updates-v1/embedded.zip`，额外空间约为一个标准 ZIP 的大小。完整离线安装器不作为基线。跨版本缺少匹配基线时直接提示完整包大小。
- 增量票据绑定来源和目标摘要、版本、通道、增量长度与摘要。客户端验证后从原包复制未变的压缩数据，在临时文件中重建完整 ZIP，再按原票据校验。仍需完整包落盘与解压空间，不能单独安装或回退某个模块。
- 增量下载或重建失败后，需再次确认才下载完整包。取消则保持当前版本。启动探测与回退沿用原流程。初次部署新外层启动器遵守上述独立安装要求。保留 v1 附件格式不能保证旧程序可以读取新版研究数据。

## 上线前验收范围

使用一次性密钥、测试版更新源和独立测试工作区验证正常升级、签名错误、下载截断、空间不足、断网冷启动、候选启动失败、旧版本恢复、用户取消、计算中下载、回退后新旧研究可读。对照原始研究文件和索引，确认更新器没有替换或删除用户内容。清理本次测试产生的临时包、密钥和研究，并记录磁盘变化。不同数据代次不得通过本通道原地升级。

## 标准版与完整离线版

同一轮验收、同一公钥与序号。标准 EXE 和应用内 ZIP 都包含 WebView2 加载器、托管库与许可，使用系统已装的 Evergreen 运行时。缺少时提示安装或改用离线版，启动器不主动联网下载依赖。标准版不设 64 MB 门槛，保留更新协议与解压安全检查。完整离线 EXE 只额外内置经 SHA-256 固定的微软 x64 独立安装器。仅当未检测到运行时才调用它。两版共享研究库与后续更新通道。

在干净暂存目录执行，WebView2 文件单独放在 WebViewFiles 目录中。省略 OfflineOutputFile 时只生成标准版，无需提供独立安装器。正式发布同时保留两个 EXE，更新只签标准 ZIP。

```powershell
./desktop/pack-compact-trial.ps1 -Stage $Stage -WebViewFiles $WebViewFiles -OutputFile $StandardExe -OfflineOutputFile $OfflineExe -UpdatePublicKey $PublicPem -UpdateSequence $Sequence
```

### Required post-use lifecycle gate (stable signed channel)

Signing creates an internal candidate; it never certifies actual user behavior. The public publication verifier requires the signed-after-use receipt even if this release changed only a minor field or documentation. The host independently verifies the official prior stable assets using release-history SHA-256, old and new standard launcher embedded ZIP / RSA public key / serial, the exact signed candidate ZIP and delta, and ZIP `dist/build.json` against clean candidate HEAD/version. It re-hashes every installed file observation against the ZIP, checks the real production updater's signed Pending/Active state (no rollback/recovery), the identity of the same prior saved study and solved reference, a rendered Practice action with server settlement, normal exit, and two subsequent ordered cold opens of the actual previous standard launcher. By default both full and incremental paths must pass in separate fresh Sandboxes when a signed delta exists. The narrow, automatically derived and artifact-bound UI_PATCH policy in [release-impact-tiers.md](release-impact-tiers.md) may require only the delta transport: the full ZIP and signed adjacent reconstruction are still independently verified, and all native behavior assertions remain identical for the selected real transport. The unrun full transport is recorded as not-required, never PASS. Test pins or old receipts cannot stand in for the final production bytes. The final EXE is independently read for embedded payload identity; this gate uses the previous released EXE to exercise the upgrade and does not certify a fresh standalone installation of the new EXE.

The Windows Sandbox is network disabled, uses only read-only mapped assets/public pin, and performs a real native stage with offline transport. It writes a trace, two screenshots and structured guest observations (including six per-file inventories). A host-generated receipt binds the exact asset and acceptance-script SHA-256 values and every trace's digest. The publication gate parses the observations again rather than trusting the PASS status alone. This is a reproducible local QA proof, not remote trusted-hardware attestation; the release owner must trust the execution host and keep original traces. It intentionally does not waive this gate for a missing/major/first-channel base: such a change needs a reviewed separate onboarding/migration acceptance protocol before it may be public. No signing secret, production user directory, remote API call or new solver calculation participates. `desktop/update-release.mjs verify` alone only verifies candidate asset cryptography and delta policy, and must not be used to authorize GitHub publication. Negative contract checks: `node --test desktop/test-release-lifecycle-gate.mjs`. Archive the lifecycle receipt, exact asset hashes, per-mode `host-files.json` and raw `results` subdirectories with release evidence; avoid archiving the duplicate Sandbox payloads after acceptance.

</details>
