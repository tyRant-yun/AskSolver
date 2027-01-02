# AskSolver 官网与 Windows 分发

DesktopV1 正式版提供一个独立 EXE，另有完整更新 ZIP、两份更新票据、研究 Skill ZIP 和列出前五件的 SHA256.txt。详见 [DesktopV1 构建和分发](../desktop/go/candidate/README.md)。工作台内置 CEF，保留旧安装和 PolicyV1，不自动跨通道升级、迁移或增量更新。同一 DesktopV1 通道如有经过签名及绑定验证的差分包，可使用匹配基线增量更新。以本页 Windows x64 栏中的分发状态为准。

官网源码在 [site/](../site/)，从 [原站 cf77848](https://github.com/tyRant-yun/AskSolver/tree/cf77848f43cd4f75f8bc36d8d1490666f805fbfd/docs) 迁入，包含中英文首页、产品演示、字幕、安装说明和合成示例。反馈表单在 [.github/ISSUE_TEMPLATE](../.github/ISSUE_TEMPLATE)。官网不是求解器运行入口，站点更新也不会更新已经下载的程序。

## 发布入口

[产品 Releases](https://github.com/tyRant-yun/AskSolver/releases) 是安装包、更新附件和历史下载的统一入口。官网与应用使用同一个仓库。新版本只向此处发布，再同步官网配置及中英文 README。

## Windows x64

**[v0.6.1 · Windows 11 x64](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.6.1)**，公开日期 2027-01-02 UTC，源码提交 [458a3d9ce4aee5ae464e152cbeb0511b365a75d5](https://github.com/tyRant-yun/AskSolver/commit/458a3d9ce4aee5ae464e152cbeb0511b365a75d5)。

| 公开附件 | 用途 |
|---|---|
| [AskSolver-0.6.1-win-x64.exe](https://github.com/tyRant-yun/AskSolver/releases/download/v0.6.1/AskSolver-0.6.1-win-x64.exe) | 独立安装包，284608266 字节，SHA-256 `8286ddd576a6c621c014e328b84cdd4fe4a9a8a66e9cca4d19e27bae3b65ad22` |
| [asksolver-research-0.6.1.zip](https://github.com/tyRant-yun/AskSolver/releases/download/v0.6.1/asksolver-research-0.6.1.zip) | 选装研究 Skill，SHA-256 `d570ed93d5417ca7decfde3c16b3299440de2ba4ecbe85fbea566386fef179b7` |
| AskSolver-desktop-win-x64.zip | 完整更新包 |
| AskSolver-desktop-win-x64.ticket | 更新包票据 |
| AskSolver-desktop-win-x64.installers.ticket | 安装包票据 |
| [SHA256.txt](https://github.com/tyRant-yun/AskSolver/releases/download/v0.6.1/SHA256.txt) | 上述五个附件的摘要 |

EXE 未附 Windows 发布者签名。两份票据分别用于校验安装包和更新包。请保留系统防护，来源存疑或哈希不符时停止安装。

首次安装请下载 EXE。提供以 v0.6.0 为基线的签名增量包（差分包）；请按发行说明及实际客户端能力选择更新方式。旧 PolicyV1 不会自动升级到 DesktopV1；保留工作区与研究文件，数据不会自动迁移。

[安装说明](https://tyrant-yun.github.io/AskSolver/windows/) · [English](https://tyrant-yun.github.io/AskSolver/en/windows/) · [Agent](https://github.com/tyRant-yun/AskSolver/blob/v0.6.1/INSTALL-AGENT.md)





可选增量包：v0.6.0 的匹配 ZIP → v0.6.1，[差分包](https://github.com/tyRant-yun/AskSolver/releases/download/v0.6.1/AskSolver-desktop-win-x64.from-9ed765bc4b3df8f8878e9bfda50b74eeab208d268a00942a8b10baa390518267.delta)、[对应票据](https://github.com/tyRant-yun/AskSolver/releases/download/v0.6.1/AskSolver-desktop-win-x64.from-9ed765bc4b3df8f8878e9bfda50b74eeab208d268a00942a8b10baa390518267.delta.ticket)、[独立校验清单](https://github.com/tyRant-yun/AskSolver/releases/download/v0.6.1/SHA256.delta.txt)。差分附件已验证，不代表每个旧客户端都可自动消费；请按本版发行说明及实际更新器能力选择传输。

### v0.3.9 已撤回

v0.3.9 使用统一策略存档时，GPU 求解可能在测量显存前就失败。仅凭这个错误无法判断显存是否不足，也不能认定所有存档都已损坏。请保留原安装目录、研究文件和工作区。不要删除、迁移或用旧版本覆盖 PolicyV1。

撤回仅将 GitHub Release 498331638 设回草稿，保留标签、正文与附件。GitHub 的 latest 可能指向更早版本，不能作为覆盖安装建议。[历史分发记录](https://github.com/tyRant-yun/AskSolver/blob/15e2a5fee4f729b76d3e697fb017ca68788338e3/docs/site-release.md)只供追溯。

## 历史预览包 / Archived previews

[预览版 4 / Preview 4](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.1.0-preview.4) · [Windows x64 GPU Beta ZIP](https://github.com/tyRant-yun/AskSolver/releases/download/v0.1.0-preview.4/Riverline-Windows-x64-GPU-Beta.zip)。ZIP 与哈希以该发布页实物为准。

### 历史 CPU 预览 / Archived CPU previews

| 版本 · 原始说明及校验文件 | ZIP 字节数 | ZIP SHA-256 |
| --- | ---: | --- |
| [Preview 3](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.1.0-preview.3) | 334,939,868 | `85eb98d8503e9bc3184c447bc63cf8f26671753209468356240098e086f20038` |
| [Preview 2](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.1.0-preview.2) | 353,196,779 | `fb1ddf3ccc4e85ca06c239d0cdfc717ad8d67a3ccaa5ba5cda73e4ee879affdc` |

历史包是 Windows x64 未签名 CPU 预览版。表中数值来自 GitHub 资产元数据及原始 SHA256.txt；下载后仍应计算本地文件哈希。Preview 2、3 完整保留原标签指向的网站快照、ZIP 和校验文件。原站的 [19 个公开提交](https://github.com/tyRant-yun/AskSolver/tree/42e7524b4518519fe4528b63f04b2eb46071e9de) 已并入本仓历史。旧网址仅作兼容，构建、安装和更新均无需旧仓。不要把它们重打在当前产品提交上，也不要使用仅适用于正式版的 latest 链接。

Preview 2 and 3 retain their original website tags. For historical research, verify the ZIP against the SHA256.txt attached to that exact tag. [Install DesktopV1 and keep your existing workspace](https://tyrant-yun.github.io/AskSolver/en/windows/).

## 静态站点维护与发布

[中文首页](https://tyrant-yun.github.io/AskSolver/) · [English](https://tyrant-yun.github.io/AskSolver/en/)

GitHub Pages 使用 `gh-pages` 分支根目录。产品仓只将 `site/` 的内容发布到该分支，绝不上传仓库根、开发依赖、本机研究库或候选安装文件。网站与 Windows 程序独立发布。已撤回的 v0.3.9 来自 `d43a599`，历史 v0.3.8 来自 `cdb242a`，历史 v0.3.7 来自 `c718b0a`，历史 v0.3.6 来自 `d7d8eb0`，历史 v0.3.5 来自 `419d493`，历史 v0.3.4 来自 `05b2a41`，历史 v0.3.3 来自 `e759f8b`，历史 v0.3.2 来自 `1867551`，历史 v0.2.2 来自 `7fe94aa`，v0.2.1 来自 `91dc1ba`，v0.2.0 来自 `d325c8e`，v0.1.3 来自 `bd33dd0`， v0.1.2 来自 `e568f73`，v0.1.1 来自 `5aace4f`，v0.1.0 来自 `32157c9`，Preview 4 来自 `91fdd4c`。当前 54 秒产品片结合 ASTRA 桌面实录和同档网页案例（0.5.3 导出）。实录跨 #188 至 #191 的多次构建，不随下载版本改标。

### 如何更新内容

- [分发状态和安装参数](../scripts/site/distribution.json)由[撤回保护](../scripts/site/withdrawal.mjs)一起核对。暂停期间保留 v0.3.9 的历史身份，站点、AI 索引和两份 README 均不得提供下载或代装入口。恢复后仍须在已知问题中保留旧版本撤回原因和工作区保护说明。
- [内容入口](../scripts/site/content.mjs)中的 `release` 由同一数据文件提供。使用固定标签。只将实测过的产品行为归入发行说明，单独标注示例、历史实验和源码能力。
- 官网样本以 [数据清单](../site/samples/index.json) 为准。只从独立证据目录投影已核对的翻牌与转牌，禁止发布原始存档、河牌及设备信息。影片标注实际录制版本。
- `features` 与 `extras` 中可按项修改双语文案、替换图片或设置 `enabled: false`。至少保留一个分析视图。扩展功能状态用 `preview` 表示新版演示，`local` 表示开发环境演示。确认公开包可用后才改为 `public`。练习画面来自补齐 PokerKit 0.7.8 规则环境的独立副本。未承诺下载版练习依赖齐全。当前独立 CPU 引擎可查看行动 EV，未把终局 EV 归因列为可用功能。
- [模板](../scripts/site/build.mjs)和[指南](../scripts/site/guides.mjs)生成双语首页、安装页、入门页、性能页、AI 索引、robots 和 sitemap。不要只改生成文件。样式和交互入口分别为 `site/site.css`、`site/site.js`。图片按原界面等比压缩，组合展示使用同一帧裁切。新增公开文件须检查 [站点白名单](../scripts/check-release-site.mjs)。原视频和旧图片保留历史路径。
- 生成后执行以下命令。静态文件无需服务器端运行时。预览视频章节时使用支持 HTTP Range 的本地服务器。

```powershell
node scripts/site/build.mjs
node scripts/check-release-site.mjs
git diff --check
```

[性能文案](../scripts/site/performance.mjs)绑定特定 Solver 报告，调整前先核对计时起止点和存档模式。根目录 [llms.txt](../llms.txt) 是 AI 导航源，随页面生成同步到官网。

### 从撤回状态切换到 DesktopV1 首发

只在产品发布负责人完成正式签发、同一成品的安装验收、授权公开与匿名回读后使用。准备独立的干净官网工作树，先核对产品主线和本次正式标签的源码关系。回执目录放在仓库外，只收下表的公开文件和非敏感校验结果，JSON 使用 UTF-8。不要把签名材料、凭证或临时签发结果交给官网任务。

| 本地输入 | 取得方式与核对范围 |
|---|---|
| `latest.json`、`tag-commit.json` | 匿名读取本仓 GitHub REST 的 `releases/latest` 和对应新标签的 `commits/<tag>`。必须为本版公开稳定发行，提交应与正式验证结果一致。日期取公开时间的 UTC 日期。 |
| `INSTALL-AGENT.md` | 本版标签的公开原文，与源码指南和双语提示逐项核对。 |
| `public/` | 从同一公开发布页匿名重新下载全部六件（附正式差分资产时为九件），目录仅含对应发行的文件。用现有 `check-set.mjs` 逐文件复算大小与摘要，再同公开元数据、原组装结果及五行基础清单比对。附差分包时另有两行清单、实际 verify-delta 与可信公钥等独立回执，见 [差分发布流程](../scripts/site/README.md)。 |
| `attachments.json`、`verified.json` | 发布负责人交接正式组装脚本生成的附件清单和同批次 `desktop-release.mjs verify` 输出的单个 JSON 对象。核对 DesktopV1、独立分配的正式序号、标签、提交、EXE 身份和更新包大小。载荷树摘要在这里仅检查格式。临时票据也可产生相同形状的回执，发布负责人须另行核对正式信任链、载荷树和绑定的实包验收。 |
| `publisher.json` | 对公开 EXE 执行下方只读检查，将结果写入回执目录。当前安装指南说明 EXE 未附 Windows 发布者签名。遇到其他状态先复核文件和指南。更新票据与 Windows 发布者签名分开核对。 |
| `notice.json` | 使用最新 `node --import tsx scripts/verify-notices.ts --readback` 的 JSON。必须为有效的 preserve，且与本地签名校验的代次和摘要一致。部署时再次核对分支头及公告原字节，独立公告已前移时先停止并同步。 |

以下命令使用 PowerShell 7.4+ 和 Node 24。`$proof` 为上述目录的绝对路径；将 `N` 替换为本版正式发布序号。首次调用只检查并列出计划。生成器不联网、不签发、不推送。它只验证输入的一致性，无法独立证明回执来源、下载可用性或实际安装能力。

~~~powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$exe = Join-Path $proof 'public/AskSolver-0.6.1-win-x64.exe'
@{ status = (Get-AuthenticodeSignature -LiteralPath $exe).Status.ToString()
   sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $exe).Hash.ToLowerInvariant()
} | ConvertTo-Json | Set-Content -Encoding utf8 -LiteralPath (Join-Path $proof 'publisher.json')
node scripts/site/prepare-desktop.mjs $proof --serial=N
~~~

人工复核真实回执与计划无误后，在同一干净的官网工作树生成待审改动。这一步再次核对证据，写入双语文档及分发配置，随后重建站点并调用本地静态门禁。

~~~powershell
node scripts/site/prepare-desktop.mjs $proof --serial=N --write
node scripts/check-public-release-site.mjs (Join-Path $proof 'latest.json')
node --test tests/site/desktop-release.test.mjs tests/site/study-guides.test.mjs tests/solver/published-site.test.mjs
git diff --check
~~~

核对全部改动，再按下文执行发布后独立官网 PR 和 Pages 验收。生成失败时保留暂停站，检查本地差异，在新干净工作树重做，不上传部分生成结果。需要撤回时用独立审核的后续提交恢复暂停内容，保留实际线上公告及历史标签，不推荐旧安装包。正式发布触发的 `published-site` 最多等约 20 分钟同步 main 元数据。超时后在官网和公告同步完成时复核或重跑，不能据此提前开放下载。

### 接入与复核

1. 从最新 main 建分支。检查双语页面、窄屏导航、键盘、减少动态效果、图片缩放、各下注分支、视频字幕、章节、全屏、下载和反馈入口。脚本只核验本地内容，不能证明外部文件可用。
2. PR 合入并确认 main 的 site 树后，在单独的 gh-pages 工作区应用该树。保留现有分支历史，检查差异和发布树，无授权不推送。普通 Pages 发布必须保留实际线上签名公告的逐字节快照；已有更晚公告时先独立验证并同步至候选树，不得用 main 中过时公告覆盖。`node scripts/check-release-site.mjs --deploy` 只允许保留；`node --import tsx scripts/notice-pages.ts --check GH_PAGES_WORKTREE SHA40` 检查候选唯一父提交等于当前官方分支、实际提交内的公告字节。明确授权后用同脚本 `--push` 非强制推送。确要发布新公告才按 [公告生产流程](notice-production-handoff.md) 使用 `--publish-notice`，核验实际线上回读。
3. 发布后匿名回读中英文首页与全部指南，核对真实 HTML 数量、canonical、hreflang、分享图、站点地图、反馈、下载和清单。按 main 与 gh-pages 对应提交的文件表逐项比对公开原始字节，排除部署标记 `.nojekyll`，对独立公告另核签名与部署状态。静态内容尚未刷新时记录差异并在刷新后复核。仅在实际包含视频时检查分段请求。

4. 正式 Release 工作流检查最新版本、SHA256.txt、双语 README、安装指南、部署树、两种语言的线上首页和签名公告。Pages 构建负责全部文件逐字节回读。复用同一发布和部署的成功记录。需要完整重放时手动触发工作流，或运行 `node scripts/check-published-site.mjs` 和 `node --import tsx scripts/verify-notices.ts --readback`。下载与安装单独验证。

产品版本更新另按[产品发布门禁](product-release-baseline.md)执行。

### AskSolver 品牌迁移后的官网媒体

- 2026-12-24：下线带 Riverline 标志的旧完整截图和两部影片，保留无旧品牌的真实矩阵裁图、组合详情和现有跟注/弃牌频率。功能卡片改用文字，主页转向双语快速上手指南。未重新录制、修图或计算。
- 历史媒体完整保留于 [旧站快照 `426064f`](https://github.com/tyRant-yun/AskSolver/tree/426064f72a45170ffbd13f2112394b722554fd32/site/media)，不再部署在当前官网。恢复视频时应同时恢复对应真实版本证据、字幕及 VideoObject 结构化数据。

### 首页与当前源码证据

首页由 `scripts/site/home.mjs` 生成。首页读数、内嵌矩阵及独立工作台都绑定同一份公开样本。变更数据后按[站点构建说明](../scripts/site/README.md)同步生成两种语言并验证。

社交分享图更新后运行 `node scripts/site/build-share-cards.mjs`，再重建静态网站；分享图 URL 使用图片内容哈希。

## ASTRA 历史样例的验证范围

0.5.3 留存的翻牌、转牌回执没有逐节点的研究身份。导出器仅允许已核对的完整 404 个投影，按文件名排序后对文件名和解析后的整份回执逐条编码并累计 SHA-256。冲突身份、缺项和内容改变均在写文件前拒绝。禁止按待发布输入自动刷新基准。

此校验可复核历史投影的一致性。公开的 astra.input.json 是参数摘要，旧索引中的档案标识也无法证明已独立核对原始清单。复算新案例须另行提供可公开的范围、完整行动树、费用、精度与停止条件、引擎版本和原档与清单各自的摘要，不沿用历史样例身份。
