# 旧版 WebView2 发布分级记录

现行发布按 [DesktopV1 流程](windows-release-updates.md)执行，旧版分级和例外不适用。保留原有 CI 回归。

<details>
<summary>展开旧版分级规则与验收命令（仅供追溯）</summary>

## 决策（变更影响、而非版本号）

按受影响的行为选取真实证据。写历史文档、CI 绿、已有截图或当前源 PR 绿都不等于产品通过。由真实相邻已发布基线与本次源码、签名产物共同选择门禁；不提供 `--skip`、用户自报风险级别或 PR label 降级接口。0.3.8 的单次环境例外只属于该已发行版本；后续规则不从它继承任何豁免。

|层级|自动条件|执行要求|
|---|---|---|
| NO_BINARY | 已列明 README/Markdown 文档及独立站点静态文件；无产品变动 | 文档/网站检查即可，不重打产品二进制、不重新签名。共享品牌素材、通用网站生成器等未知路径不在静态名单中；已确认独立于产品构建的 content/guides/home 网站内容渲染代码可不出二进制。|
| UI_CANDIDATE（规划）→ UI_PATCH（实际）| 同 minor 的相邻正式 patch；源 diff 仅五个有现行 field evidence 的已审计 CSS 文件、非产品静态文档、严格 version-only package metadata。实际 signed ZIP 所有保护输入的字节必须不变，仅允许可证明 CSS / 内容哈希引用 / 生成身份 metadata 的预期变化。| 完整签名、序号、相邻 delta 重构、附件 SHA、源 CI、实际受影响 field gate；若存在 signed delta，执行一次真实 delta 的完整原 after-use（实际旧 launcher 升级、Practice、旧研究回读、两次冷启动、安装文件无额外/坏文件等同样严格）。未运行的 full transport 明确记录 notRequired。没有 delta 收益时仍做一次 full。|
| FULL（默认）| 大/小版本只要有未知或关键变化，或 UI 候选的任一源/实包条件失败，如 Node/Python、服务端、worker/native EXE、安装布局、启动器源码、存档/迁移、权限/安全、依赖/构建/发布门禁、组件/跨仓 pin、未证明的字节漂移 | 原双运输 native lifecycle（有 delta 时）与原 publication verifier；按实际影响运行存档、计算、性能、模型或 UI 的相关门禁，不是每次全量重训。 |

同 minor 是初版**附加**保守条件，不是充分条件。当前五项 CSS 之外的 React/component/useEffect/状态、语言逻辑、业务 patch 仍 FULL；如果将来要支持，先证明受保护依赖闭包和真实产物边界，补明确 field behavior witness、负例、评审后纳入名单。不以文件扩展名或文件夹名称概括所有 UI 代码。

## 使用与证据

源码阶段从 canonical 已发布 tag 对应的准确提交和候选 HEAD 查影响（仅计划，不是放行证据）：

```powershell
node desktop/release-impact-tier.mjs $PreviousCommit $CandidateCommit $PreviousTag $ReleaseTag
```

本次联合候选的 `test-release-lifecycle.ps1` 增加必填 `-WebViewFiles`，先运行独立环境预检；`verify-product-publication.mjs` 参数不变。前者的 prepare 从原 releaseFacts 独立核对正式资产来源、签名/序号、相邻基线/重构、真实外层嵌入签名 ZIP 和公钥等，再从真实保护输入要求两份 version metadata 仅变版本；两份实际 ZIP 读出所有路径/内容 SHA；源码与包证据不足一律 FULL。非目标 build identity、无原基线签名仍拒绝，不因环境阻碍降级。如果计划范围 NO_BINARY，正式生命周期入口拒绝新二进制发行。所有计划及最终理由绑定 exact source/head、签名全量与 delta 衍生物和收据的 tier digest；新的 `run.json` 保存详细 tier 决策。实际 verifier 重算 tier，不接受收据里的自报跳过。原选中运输的所有字段、安装库存、行为断言保持不变。

正式 publication 另外使用 canonical GitHub API 确认 HEAD 为 main，准确 merge PR 的已测源树与候选树相等，复用 Product delivery 的正向具名 workflow/job 校验。此证据只表示 source gate；实际字段观察、签名和 after-use 仍独立。旧已发布的 0.3.8 与其签名资产不重写；本规则只适用于后续新候选。所有 receipt/JSON 原始证据继续按原发行记录归档。

支付模型、宽树训练等仅在受影响时触发。历史独立 Change Impact proof 候选定义跨仓 scope、closure、排除证据语义，可继续作为计划层（不把 unaffected 当 PASS）。本次没有引入其尚未整合的 v2 harness 依赖；使用现存的 Product field acceptance、releaseFacts 和 canonical source delivery，严格包 manifest 也覆盖 vendor/CPU/GPU/Core/Bot 实际二进制的静默漂移。联合候选在 `test-release-lifecycle.ps1` 中先运行独立默认 WebView2 环境探针；仅 READY 后进入原 prepare 并推导 tier。环境阻塞始终是环境阻塞，不以较轻门禁掩盖。

## 速度与当前限制

这是可验证的最小快速路径，不是宣称所有普通补丁现在都能快速出包。当前 Vite 的每次构建 id 可能进入 JS，服务端嵌入产品 version，native csc 通常重编，会使实际 manifest 出现未证明 byte drift，自动回到 FULL；首个引入此政策的版本本身也应 FULL。CSS 样式由真实源和受影响 field 检查约束；只接受两份精确 index 中分别引用的新增/移除 content-addressed CSS，拒绝无引用 CSS 漂移及同一 content-address 下内容改变；已审查的样式源码与版本文件也必须在相邻两树中均为普通文件。CSS 产物及精确 index 的样式 href 可变，脚本内容/引用、Node/Python/runtime、两份 native inner EXE 不能变。外层 standard EXE 因嵌入新 ZIP 整体 SHA 本来会变，依旧检查其嵌入物/公钥/序号及未改动构建源；它不是“外层 EXE 逐字节相等”的证明。既有生命周期用真实旧 launcher 进入新签名内层 EXE，不证明新外层 standalone 的零 Runtime 首装，另按产品安装契约真实验收。

实际快速化的下一步是 build 可复现、版本 metadata 与服务逻辑分离、native/runtime 按源码与工具哈希稳定复用、UI bundle identity 与包 manifest 可证明分离。Go 后端迁移可以保留这份 release protocol（source identity + dependency closure + packed identity + signed adjacent update + affected behavior evidence），但不应为目前 Node 临时重写大型工具治理。版本字符串或“理论上无关”不能当作未验证的运行时差异豁免。

定向回归：`node --test desktop/test-release-impact-tier.mjs desktop/test-release-lifecycle-gate.mjs desktop/test-release-delta-gate.mjs`。真实候选若符合 scope 再走现有 Windows 流程；合并后的首轮仍需真实验收。CLI fixture 只是策略回归，不能制造真实四阶段证据。

</details>
