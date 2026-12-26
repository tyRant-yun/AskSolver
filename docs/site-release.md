# AskSolver 官网与 Windows 分发

DesktopV1 首发使用单个安装包、更新 ZIP、两份票据、Skill ZIP 和五项 SHA256 清单。新通道附件核验通过前，保持下文的已发布版本。 参见 [DesktopV1 构建和分发](../desktop/go/candidate/README.md)。

官网源码在 [site/](../site/)，从 [原站 cf77848](https://github.com/tyRant-yun/AskSolver/tree/cf77848f43cd4f75f8bc36d8d1490666f805fbfd/docs) 迁入，包含中英文首页、产品演示、字幕、安装说明和合成示例。反馈表单在 [.github/ISSUE_TEMPLATE](../.github/ISSUE_TEMPLATE)。官网不是求解器运行入口，站点更新也不会更新已经下载的程序。

## 发布入口

[产品 Releases](https://github.com/tyRant-yun/AskSolver/releases) 是安装包、更新附件和历史下载的统一入口。官网与应用使用同一个仓库。新版本只向此处发布，再同步官网配置及中英文 README。

## Windows x64

[v0.3.9 正式版](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.3.9) · [安装与校验](https://tyrant-yun.github.io/AskSolver/windows/) · [English](https://tyrant-yun.github.io/AskSolver/en/windows/)。[标准 EXE](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.9/AskSolver-0.3.9-win-x64.exe) 为 69.31 MB，[完整离线 EXE](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.9/AskSolver-0.3.9-win-x64-offline.exe) 为 363.98 MB。请手动下载 EXE。v0.3.9 启用独立工作区，不向旧版本提供增量更新。研究保存在 %LOCALAPPDATA%\AskSolver\PolicyV1。旧工作区保留，数据不会自动迁移。本次未完成全套 Windows 安装验收。两个安装包都需要 WebView2，离线版附带运行时安装器。另附[研究 Skill ZIP](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.9/asksolver-research-0.3.9.zip)、[SHA256.txt](https://github.com/tyRant-yun/AskSolver/releases/download/v0.3.9/SHA256.txt) 和独立更新与安装文件摘要票据。签名票据不提供 Windows 发布者身份。

## 历史预览包 / Archived previews

[预览版 4 / Preview 4](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.1.0-preview.4) · [Windows x64 GPU Beta ZIP](https://github.com/tyRant-yun/AskSolver/releases/download/v0.1.0-preview.4/Riverline-Windows-x64-GPU-Beta.zip)。ZIP 与哈希以该发布页实物为准。

### 历史 CPU 预览 / Archived CPU previews

| 版本 · 原始说明及校验文件 | ZIP 字节数 | ZIP SHA-256 |
| --- | ---: | --- |
| [Preview 3](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.1.0-preview.3) | 334,939,868 | `85eb98d8503e9bc3184c447bc63cf8f26671753209468356240098e086f20038` |
| [Preview 2](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.1.0-preview.2) | 353,196,779 | `fb1ddf3ccc4e85ca06c239d0cdfc717ad8d67a3ccaa5ba5cda73e4ee879affdc` |

历史包是 Windows x64 未签名 CPU 预览版。表中数值来自 GitHub 资产元数据及原始 SHA256.txt；下载后仍应[计算本地文件哈希](../site/windows-installation.md)。Preview 2、3 完整保留原标签指向的网站快照、ZIP 和校验文件。原站的 [19 个公开提交](https://github.com/tyRant-yun/AskSolver/tree/42e7524b4518519fe4528b63f04b2eb46071e9de) 已并入本仓历史。旧网址仅作兼容，构建、安装和更新均无需旧仓。不要把它们重打在当前产品提交上，也不要使用仅适用于正式版的 latest 链接。

Preview 2 and 3 retain their original website tags. For historical research, verify the ZIP against the SHA256.txt attached to that exact tag. For new installations use the [current Windows installer](https://tyrant-yun.github.io/AskSolver/en/windows/).

## 静态站点维护与发布

[中文首页](https://tyrant-yun.github.io/AskSolver/) · [English](https://tyrant-yun.github.io/AskSolver/en/)

GitHub Pages 使用 `gh-pages` 分支根目录。产品仓只将 `site/` 的内容发布到该分支，绝不上传仓库根、开发依赖、本机研究库或候选安装文件。网站与 Windows 程序独立发布。正式版 v0.3.9 来自 `d43a599`，历史 v0.3.8 来自 `cdb242a`，历史 v0.3.7 来自 `c718b0a`，历史 v0.3.6 来自 `d7d8eb0`，历史 v0.3.5 来自 `419d493`，历史 v0.3.4 来自 `05b2a41`，历史 v0.3.3 来自 `e759f8b`，历史 v0.3.2 来自 `1867551`，历史 v0.2.2 来自 `7fe94aa`，v0.2.1 来自 `91dc1ba`，v0.2.0 来自 `d325c8e`，v0.1.3 来自 `bd33dd0`， v0.1.2 来自 `e568f73`，v0.1.1 来自 `5aace4f`，v0.1.0 来自 `32157c9`，Preview 4 来自 `91fdd4c`。官网研究画面与 64 秒教学片使用 `7007e10` 的本地工作台，与发行包分别记录。

### 如何更新内容

- [内容配置](../scripts/site/content.mjs)中的 `release` 只描述已公开的安装包。修改前核对标签、日期、源码提交、平台、签名状态、文件名、字节数和 SHA-256。下载 GitHub 实物比对后，再同步双语安装指南和 README。勿使用 latest 代替固定发布标签。
- `showcase` 独立管理界面版本、展示图、分支读数、影片和章节。替换主案例须更新 [研究参数](../site/media/case.json)、双方输入文本、原始界面取材、文字中的牌面和行动树、图片剪裁、两份字幕和上手文档。参数文件只允许原创公开教学输入，不含可载入的研究存档。网页读数按同一固定解的 IP **整体范围**记录，不得用单个组合的频率替代。
- `features` 与 `extras` 中可按项修改双语文案、替换图片或设置 `enabled: false`。至少保留一个分析视图。扩展功能状态用 `preview` 表示新版演示，`local` 表示开发环境演示。确认公开包可用后才改为 `public`。练习画面来自补齐 PokerKit 0.7.8 规则环境的独立副本。未承诺下载版练习依赖齐全。当前独立 CPU 引擎可查看行动 EV，未把终局 EV 归因列为可用功能。
- [模板](../scripts/site/build.mjs)和[指南](../scripts/site/guides.mjs)生成双语首页、安装页、入门页、性能页、AI 索引、robots 和 sitemap。不要只改生成文件。样式和交互入口分别为 `site/site.css`、`site/site.js`。图片按原界面等比压缩，组合展示使用同一帧裁切。新增公开文件须检查 [站点白名单](../scripts/check-release-site.mjs)。原视频和旧图片保留历史路径。
- 生成后执行以下命令。静态文件无需服务器端运行时。预览视频章节时使用支持 HTTP Range 的本地服务器。

```powershell
node scripts/site/build.mjs
node scripts/check-release-site.mjs
git diff --check
```

[性能文案](../scripts/site/performance.mjs)绑定特定 Solver 报告，调整前先核对计时起止点和存档模式。根目录 [llms.txt](../llms.txt) 是 AI 导航源，随页面生成同步到官网。

### 接入与复核

1. 从最新 main 建分支。检查双语页面、窄屏导航、键盘、减少动态效果、图片缩放、各下注分支、视频字幕、章节、全屏、下载和反馈入口。脚本只核验本地内容，不能证明外部文件可用。
2. PR 合入并确认 main 的 site 树后，在单独的 gh-pages 工作区应用该树。保留现有分支历史，检查差异和发布树，无授权不推送。普通 Pages 发布必须保留实际线上签名公告的逐字节快照；已有更晚公告时先独立验证并同步至候选树，不得用 main 中过时公告覆盖。`node scripts/check-release-site.mjs --deploy` 只允许保留；`node --import tsx scripts/notice-pages.ts --check GH_PAGES_WORKTREE SHA40` 检查候选唯一父提交等于当前官方分支、实际提交内的公告字节。明确授权后用同脚本 `--push` 非强制推送。确要发布新公告才按 [公告生产流程](notice-production-handoff.md) 使用 `--publish-notice`，核验实际线上回读。
3. 发布后匿名核验中英文首页、安装、河牌和性能指南共八页、canonical、hreflang、社交分享图片、站点地图、视频分段请求、指南、反馈、下载和校验文件。核对线上静态文件与 main 的 site 树。发现问题时用后续提交恢复已知良好站点，避免移动历史标签或覆盖旧发行包。

4. 发布收尾运行 `node scripts/check-published-site.mjs` 和 `node --import tsx scripts/verify-notices.ts --readback`。前者比对最新稳定版、公开 SHA256.txt、安装包元数据、main 双语 README、安装指南和实际 Pages 文件，后者独立回读已签名公告。正式 Release 和 Pages 构建触发 published-site 工作流，也能手动重跑。版本切换期间允许等待同步，失败时检查具体差异，直至两个检查通过才记录发布完成。此检查不能代替实际下载和安装验证。

产品版本更新另按[产品发布门禁](product-release-baseline.md)执行。

### AskSolver 品牌迁移后的官网媒体

- 2026-12-24：下线带 Riverline 标志的旧完整截图和两部影片，保留无旧品牌的真实矩阵裁图、组合详情和现有跟注/弃牌频率。功能卡片改用文字，主页转向双语快速上手指南。未重新录制、修图或计算。
- 历史媒体完整保留于 [旧站快照 `426064f`](https://github.com/tyRant-yun/AskSolver/tree/426064f72a45170ffbd13f2112394b722554fd32/site/media)，不再部署在当前官网。恢复视频时应同时恢复对应真实版本证据、字幕及 VideoObject 结构化数据。

### 首页与当前源码证据

首页由 `scripts/site/home.mjs` 生成，中文和英文共享模板，视觉样式集中在 `site/home.css`。`site/media/workbench.webp`、`site/media/evidence-panel.webp` 来自正式 `/solver/real` 界面和现有教学解；`site/media/workbench-evidence.json` 记录源码提交、档案、行动线、工具数值和回放限制。展示的是当前主线的本机工具回执，不是模型在线演示、新解算或已发行安装包。更换截图必须同期更新证据并实际渲染验收。

社交分享图更新后运行 `node scripts/site/build-share-cards.mjs`，再重建静态网站；分享图 URL 使用图片内容哈希。
