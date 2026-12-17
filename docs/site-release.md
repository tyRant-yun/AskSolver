# Riverline 官网与 Windows 分发

官网源码在 [site/](../site/)，从 [原站 cf77848](https://github.com/tyRant-yun/riverline-releases/tree/cf77848f43cd4f75f8bc36d8d1490666f805fbfd/docs) 迁入，包含中英文首页、产品演示、字幕、安装说明和合成示例。反馈表单在 [.github/ISSUE_TEMPLATE](../.github/ISSUE_TEMPLATE)。官网不是求解器运行入口，站点更新也不会更新已经下载的程序。

## Windows 预览包 / Windows previews

[预览版 4 / Preview 4](https://github.com/tyRant-yun/poker_coach/releases/tag/v0.1.0-preview.4) · [Windows x64 GPU Beta ZIP](https://github.com/tyRant-yun/poker_coach/releases/download/v0.1.0-preview.4/Riverline-Windows-x64-GPU-Beta.zip)。ZIP 与哈希以该发布页实物为准。

### 历史 CPU 预览 / Archived CPU previews

| 版本 · 原始说明及校验文件 | ZIP 字节数 | ZIP SHA-256 |
| --- | ---: | --- |
| [Preview 3](https://github.com/tyRant-yun/riverline-releases/releases/tag/v0.1.0-preview.3) | 334,939,868 | `85eb98d8503e9bc3184c447bc63cf8f26671753209468356240098e086f20038` |
| [Preview 2](https://github.com/tyRant-yun/riverline-releases/releases/tag/v0.1.0-preview.2) | 353,196,779 | `fb1ddf3ccc4e85ca06c239d0cdfc717ad8d67a3ccaa5ba5cda73e4ee879affdc` |

历史包是 Windows x64 未签名 CPU 预览版。表中数值来自 GitHub 资产元数据及原始 SHA256.txt；下载后仍应[计算本地文件哈希](../site/windows-installation.md)。原发布仓的标签指向网站快照，不指向产品源码。不要把它们重打在当前产品提交上，也不要使用仅适用于正式版的 latest 链接。

These unsigned CPU previews are **not** builds of today's main branch. Download the complete Windows ZIP, not GitHub's generated source archives. [Verify and install](../site/windows-installation.md#english-setup) · [First study](../site/quick-start.md#english-quick-start).

## 切换站点

1. **首次切换前先验收新版 GPU 与翻前范围编辑功能。** 旧 CPU 预览仅用于历史链接兼容，禁止把它当作本仓新版发布。先确认公开范围：代码、历史、分支和第三方内容通过审查，产品仓可匿名访问。站点域名、仓库名称或身份改变时，同步更新双语页面、robots、sitemap 和验收脚本。
2. 在仓库根目录执行 `node scripts/check-release-site.mjs`，再用 `python -m http.server 8080 --bind 127.0.0.1 --directory site` 预览。开中英两页，检查移动端、视频、字幕、切换语言和下载入口。
3. GitHub Pages 选择 GitHub Actions，仅上传通过白名单检查的 `site/`，不要部署产品根目录或工程文档目录。目标为 https://tyrant-yun.github.io/poker_coach/ 和其 `en/` 子页。部署后从未登录窗口检查两页、文档、反馈入口、视频、下载与哈希，再切换仓库主页和原站指引。旧站及旧资产保留到替代入口核验完毕；保留历史直链，不依赖跨仓自动跳转。
4. 新版本按[产品发布门禁](product-release-baseline.md)从已验收的产品提交出包，发布后从公网下载并复核 SHA-256，再同步修改中英首页、安装指引、README 和校验脚本。若新包或新站异常，恢复上一份可用入口；修订包使用新版本号。
