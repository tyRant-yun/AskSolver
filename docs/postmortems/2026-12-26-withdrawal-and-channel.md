# PM-018｜v0.3.9 官网漏同步、撤回与工作区保护

2026-12-26（UTC+8）。[GPU 回归](2026-12-26-policy-worker-and-controls.md) 触发撤回。官网最初漏同步是独立的交付事故，网站更新没有修复程序。这里记录处置时的公开状态，不代表后续版本状态。

## 症状与时间线

| 时间 | 观察与处置 |
| --- | --- |
| 19:22 | Release 498331638 公开，标签和合入提交 `d43a599`。七件附件的长度和 SHA-256 已核，更新 ZIP 与两个 EXE 摘要票据验签。两款均依赖 WebView2。网页和双语指南仍未跟上此次分发。 |
| 20:18 前 | [#157](https://github.com/tyRant-yun/AskSolver/pull/157) 合入 `15e2a5f`，再发布对应 [Pages 提交](https://github.com/tyRant-yun/AskSolver/commit/e1b0c3f8045e12eae404e233618884e0998bc336)。核对首页、指南、README、下载目标与摘要，41 件公开文件回读一致。公告原始地址连接重置，使用同提交 Contents API 原文验签并保留第 1 代公告。 |
| 22:13 前 | 已授权将 v0.3.9 Release 退回草稿，未删除标签和附件。认证回读仍有原七件。匿名带 Range 的 GET 重查，两条版本 API 与七件下载均 404，latest 回到 v0.3.8。历史标签仍可访问，首次连接超时不算 404。 |
| 22:25–22:32 | [#158](https://github.com/tyRant-yun/AskSolver/pull/158) 的 [CI](https://github.com/tyRant-yun/AskSolver/actions/runs/51960441864/job/160652238116) 通过，合入 `287eaa1414128c99ea30f06e22a18e33cf5bc844`。[Pages](https://github.com/tyRant-yun/AskSolver/actions/runs/51961018480) 快进 [4ae3a68](https://github.com/tyRant-yun/AskSolver/commit/4ae3a683fd611376e714727516f68a813567baf7)，与产品 site 树 `978fb5a34dea5a8b424639c602231ed24e6031ef` 一致。匿名回读 41/41，排除部署标记。公告复查指向新提交，原文摘要不变。 |

## Know Why · 版本发布有多个独立出口

发布作业核对了二进制身份，却没有一起确认站点源、Pages 分支和线上响应。切换 Release 的可见性也不会刷新已生成的下载按钮、Agent 代装说明、结构化报价和缓存。签名票据只绑定指定字节，不是 Authenticode 签名，也不证明安装后能计算。线上公告是独立签名内容，覆盖页面时不能替换或倒退。撤回后首页导航出现另一个错误，原脚本将外部 GitHub 地址当作页内锚点，空选择器使导航失败。[修复](https://github.com/tyRant-yun/AskSolver/blob/287eaa1414128c99ea30f06e22a18e33cf5bc844/site/site.js) 只处理以 # 开头的页内链接。

**latest 回到旧版不等于用户可降级。** 在独立通道决策前，拿 `cdb242a` 的真实 v0.3.8 读者对照候选 `6d4c575` 和 Core `d950690`。目录可列 GPU 翻牌和 CPU 转牌，旧读者对后者仅支持翻牌起算。发布在 after-archive 中断，旧版遇两个硬链接拒绝确认并阻止新写。候选 `6e2043a` 等调整发布顺序和命名空间，三个旧版回退重放保全记录。派生的兼容副本能读也不能证明原档或每个派生窗口能读。[独立 PolicyV1](https://github.com/tyRant-yun/AskSolver/commit/979f42158dcfe1c01366bd98585047d8418c2226) 采用首次安装与独立序号，停止同通道兼容候选，不向旧版发送此次增量。

## Know How · 暂停分发也要实测

- 依据[撤回时的保护说明](https://github.com/tyRant-yun/AskSolver/blob/287eaa1414128c99ea30f06e22a18e33cf5bc844/site/windows-installation.md)保留安装、研究和 PolicyV1，不删、不自动迁移、不拿旧版覆盖。草稿不能收回既有副本、第三方缓存或已下载的文件。没有证据认定所有档案受损。
- 核对[网站发布流程](../site-release.md)，分别记录 Release 身份、两个语言的主页与安装页、机器可读索引、远端 site 树、Pages 提交、缓存后的字节和[签名公告](../notice-center.md)。首轮读到旧分支缓存，重新读到实际部署提交才接受。已对 18 页逐一检查 390 / 1440 px，并操作键盘、菜单、切换语言、图片放大。两种语言均无下载、代装与结构化报价。产品内浏览器构建点击已核，尚不能代替 [Windows 的实际系统交接](../field-acceptance.md)。
- `591fccc` 在集成树增加发布后线上核对与错版反例，不能倒推 #155 时已经运行。候选渲染演练和公开暂停状态分别检查。恢复分发要重新验正式包、更新与故障回退、签名附件、双语入口与线上回读。本轮没有发布修复版。

## 相关 CI 反例

[#156 的一次真实失败](https://github.com/tyRant-yun/AskSolver/actions/runs/51943615179/job/160599546235) 来自恢复清单单测。在浅克隆中，合成归档引用的历史 Git 对象不存在，`git cat-file` 失败。用当前检出中真实存在的提交造测试数据，保留不存在的基线、篡改和丢失文件必须失败的反例。[重跑通过](https://github.com/tyRant-yun/AskSolver/actions/runs/51943921164/job/160600492712)，#157 也带入[同一修正](https://github.com/tyRant-yun/AskSolver/blob/15e2a5fee4f729b76d3e697fb017ca68788338e3/tests/solver/capability-ledger.test.mjs)。未放宽真实归档的来源要求，结果仍只证明归档字节。
