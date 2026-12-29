# 当前能力与版本

## [v0.6.0 正式版](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.6.0)

Windows 11 x64 使用内置 CEF 的独立 EXE。桌面默认进入研究工作台，练习有独立入口。首次创建工作区时会显示一次中英文欢迎窗，按 Esc 即可关闭。页头保留 Discord 和 GitHub Star 入口，确认地址后由系统浏览器打开。Range Studio 可编辑双方范围和行动线，重开研究会恢复行动线和手牌，Node Lock 结果可跳回原解的对应位置。切换研究时会复用 EV/EQ 读取进程。

DesktopV1 正式序号为 7。首次安装请按[安装说明](site-release.md)核验 EXE。v0.5.4（序号 6）的匹配 ZIP 可用签名增量，v0.5.3、v0.5.2、v0.5.1、v0.5.0 和 v0.4.0 使用完整更新。保留 PolicyV1 及更早的工作区，程序不会自动迁移。详见[更新与回退](windows-release-updates.md)。

## 策略存档与求解质量

[DesktopV1](../desktop/go/candidate/README.md) 使用独立工作区。正式产品提交 [`9d5a9f43a795a9da729b2beae918133334cc71c2`](https://github.com/tyRant-yun/AskSolver/commit/9d5a9f43a795a9da729b2beae918133334cc71c2)，绑定 CPU/GPU 的 Core 提交 [`0da8eb11242232ed79079d72a76e907e81355245`](https://github.com/tyRant-yun/AskSolver-Core/commit/0da8eb11242232ed79079d72a76e907e81355245)。CPU 翻牌、转牌和河牌起算，以及 GPU 翻牌 DCFR 路径直接保存策略。打开后按所选节点读取 EV 与权益，尚未取得的数值不视作零。研究能重开与求解是否收敛分别判断。默认质量目标是根底池的 0.1%，局部行动 EV 的微差不能单独证明决策错误。

[v0.6.0 分发记录](../scripts/site/distribution.json)列出正式标签、源码提交、EXE 和独立 Skill 的摘要，以及增量的基线与目标。发布附件不能证明本机已升级。GPU 仍为 Beta，需核对设备、输入、资源预检和运行回执，小局结果不代表宽树性能。

**v0.3.9 已撤回。** 该版使用 PolicyV1 和 WebView2。GPU 预检可能在测量显存前失败。历史提交为产品 `d43a599` 和 Core `d950690`，请保留旧工作区。

[跨层能力与可恢复研究台账](capability-delivery-ledger.md)

[当前公开发行](https://github.com/tyRant-yun/AskSolver/releases/latest) · [研究使用手册](user/README.md) · [源码定位](source-map.md)

## 版本证据：按要回答的问题取证

以下入口用于定位实际证据，不把最新源码、已指定组件、已发布制品及本机运行状态视为同一个版本。换环境无需逐份阅读历史交接。

| 要确认的对象 | 依据 | 适用范围 |
| --- | --- | --- |
| 官网提供的下载 | [官方发行附件](https://github.com/tyRant-yun/AskSolver/releases/latest) · [官网元数据](../scripts/site/distribution.json) | 通过实际 tag、附件及哈希确认。站点元数据不是本机安装证明 |
| AI 研究助手 | [安装与接入](../INSTALL-AGENT.md) · [研究接口](research-agent.md) · [源码 Skill](../skills/asksolver-research/SKILL.md) | 外部 CLI/MCP 须另获桌面授权，读取当前选择还需共享视图。v0.6.0 独立 Skill 以发布附件为准，源码说明可先行修订 |
| 桌面多尺度 CPU | [Compact 合同](../contracts/solver/compact-worker.json) · [控制面板](../src/modules/analysis/CompactTrial.tsx) | 翻牌、转牌、河牌起算。新建使用统一策略存档，EV/EQ 按需读取。独立全档或高精度质量审计不作为新保存默认路径 |
| 桌面 GPU Beta | [Resident 合同](../contracts/solver/resident-worker.json) · [适配器](../runtime/engines/resident-adapter.ts) | 限定翻牌起点。先确认 GPU 型号、预检结果及可用显存，按统一策略存档保存 |
| 内嵌源码快照与 Bot pin | [组件锁](../components.lock.json) · [构建命令](../package.json) | 包括旧模板所用的引擎快照和 Bot；不代表桌面原生 worker 或本机正在运行的版本 |
| 当前产品源码或本机实际运行 | 产品 `origin/main`（源码）, [工作台与发行识别](workbench-baseline.md), 实际求解器握手/构建清单/运行回执 | 先确认具体构建或运行目标。仅知道合同 pin 或 Core/Bot HEAD 不足以证明本机实际使用；没有回执就记录未核实 |
| 官网演示 | [HU 3-bet 互动牌局](https://tyrant-yun.github.io/AskSolver/sandbox/?case=astra) · [数据清单](../site/samples/index.json) | 仅提供翻牌与转牌选定分支。河牌、求解与模型调用在桌面版完成。 |

**外部 CLI/MCP 的 Node Lock 有两类结果。** 在已登记、可读的精确原始策略档上，普通河牌窗口可生成派生档。[配对实验](research/paired-node-lock.md)需另有 `node-lock/2` 能力，限通过资源预检的翻牌、转牌或河牌完整窗口，由 CPU FP64 计算，只保存作业报告。外部实验预览、提交和作业查询均需计算授权。

**v0.6.0 的存储策略**　新 CPU/GPU 求解仅保存完整策略，按需 EV/EQ；旧 Full / Standard / Compact / RLP 不再作为新写入口，不兼容时不得静默写回旧格式。已有档案不主动删除，保留其原义或明确拒绝未知格式。正式部署完成与实际 GPU 硬件大树、宽树性能门禁是不同验收范围。[决策](design/solver-storage-decision-2026-12-25.md) · [入口退役审计](design/strategy-writer-retirement.md) · [现场复盘](postmortems/2026-12-25-valued-writer-retirement.md)。

Compact 和 Resident 的当前源码 pin 分别从自己的 JSON 合同读取，不手工同步到这个表。按[原生升级说明](desktop-solver-upgrades.md)核对合同、构建记录和运行回执。历史版本从其发行 tag 下读取同名合同。

## 支持范围

- 单挑翻后研究支持设置范围与行动树、资源预检、查看频率和期望值、重开本地研究。六人桌翻前位置可用于选择两方进入研究。
- 计算资源与精度依赖局面。训练误差、存档复核和网页示例分别记录。[性能数据与条件](https://tyrant-yun.github.io/AskSolver/performance/)
- 练习对手与求解器职责分离。实战频率、独立求解的局部 EV 和训练评分各有前提。[数据来源](data-sources.md) · [职责边界](repository-boundaries.md)

早期实现、原型及已知限制见[历史状态快照](archive/pre-0.1.0/current-status.md)。旧记录仅说明当时的构建。

## 历史发布证据（以下不是当前指令）

### 2026-12-25：正式发行 v0.3.8

候选恢复源为 776624966b23dd7bb9f45e9eb06ebffb1cb2fe8d（Git tree f4b980b3f73aaf552063459f828a3fa96bc4fc1d）；本轮另加入 v0.3.8 版本元数据和实际回读通过的公告信任配置。Core Compact 与 Resident/Study pin 均为 d3d7830221c168f8500e548cf7599d80393da78f（Core PR #52 已合并）。正式发行 [v0.3.8](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.3.8) 对应产品提交 `cdb242afcd98b069e495c4cc2d45e72b315a0638`、官方 Node.js 24.24.0 LTS 与更新序列 16；公开全部八个附件的 SHA-256 与待发布制品一致。签名、上一稳定版差分重构、源码门禁、14 项工作台 UI 检查及测试编译的 Windows 原生启动已验证。独立 Windows Sandbox 无法初始化旧正式版的 WebView2；因此该版正式 EXE 全量/增量升级后使用及两次冷启动未完成，在维护者明确批准的一次性例外下发行，不视为完整实机门禁通过。

- 保存链路：已认证 GPU producer 的 Full / Standard / Compact 默认直接生成所选 S3 档；CPU 已认证 8/16 位训练表默认原生宽度冻结；显式旧版转换及 RLP 仍保留。后处理无需默认重复独立 FP64 / BR 审计。实际新机 CPU compact 构建和 resident Study/GPU host-only storage-capabilities 握手已通过；不等价于六路径原生保存或宽树性能验收。
- 结果显示：低 reach/条件动作投影是显示层行为，底层策略、求解和归档不更改；相对着色保留绝对值和未知状态。
- AI：有界可调预算、最终回答恢复及上下文投影，配套压缩控制栏与输入交互；提供契约和实际 UI 门禁，不将模拟 Provider 结果宣称为真实模型质量。
- 公告：独立 RSA 公钥与 updater 公钥分离，空 generation 1 已由官方 Pages 发布（[gh-pages commit](https://github.com/tyRant-yun/AskSolver/commit/afe95ea760e74e4473c4c30b7dd68237036fc450)，deployment 8841771570）。正式 URL 与不可变部署 tip 实际读回完全一致；认证 payload SHA-256 为 ffc95ea44124dee011c7bf3fa609d8aca945d5e2ebae94bbcc9bbfa2d9e2d6c8；active pin 门禁通过，有效期至 2027-01-01T10:38:47Z。v0.3.8 已内置公告信任配置，旧 v0.3.7 客户端不具备此功能。公告数据与发行产物分别取证。

详细设计、约束与证据参见 [存档验收设计](design/storage-six-path-acceptance.md)、[硬件及原生求解器更新](desktop-solver-upgrades.md)、[Agent 运行预算](design/agent-runtime-budget.md)、[公告中心](notice-center.md)；实际签名安装/升级/重启、相关真实 UI/Native 和运行时字段证据必须绑定本轮合并后的精确源码。

### 2026-12-25 正式发行 v0.3.7

正式版 [v0.3.7](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.3.7) 的产品提交为 `c718b0aa44fc9665f414376f640a623b83687242`，Core pin 为 `de712efa690186c597960b72b5c96f7409a2d048`。签名 Full 与 v0.3.6 增量升级分别在真实 Windows Sandbox 完成练习、旧研究回读、两次冷启、568 个安装文件完整性检查（无回退）；正式专项验收 5/5 通过。已发布全部 8 个附件并核对 SHA-256；正式安装包不等于后续主线。以下保留候选源码验收的历史范围与限制。

### Agent Harness 与研究界面（源码阶段历史证据）

统一候选在源码提交 `3ef93e8b1fca56824e0b69b51a96be85baf199e6` 已完成本轮实现与独立验证；该标识是候选源码证据，不是正式安装包或发布 tag。现有安装仍以实际版本、签名包和运行回执为准。

- 研究界面概率显示支持百分比/千分比切换，默认百分比且记忆选择；近零到达组合只在有完整联合权重证据时默认淡化，可以展开原值，不改变解、汇总、AI 查询或档案。参见[概率显示与到达率](design/workbench-probability-display.md)。
- 共享研究服务新增 `range.analyze` / `range.contrast`：在同一真实节点和席位按相容联合到达做语义分组、覆盖核对和配对对照；策略档默认读取不触发 EV 求值。内置 Agent 使用相同证据契约，显式恢复仅用于符合条件的失败尝试，不能补全档案本身缺失的数据。参见[研究接口](research-agent.md)、[共享契约](design/agent-harness-contract-v1.md)。
- 已验证真实小 Full/同源 Policy 档案、外部 CLI/MCP、实际工作台的中英文展示、同会话多轮、失败后的显式恢复、结构性缺失及真实视图确认。详见[独立验收报告](research/agent-harness-independent-gate.md)。模型使用受控脚本服务，不是实际付费模型效果评测；未执行新的宽树训练。最终发布/安装/增量升级验收不在本次源码证据范围内。

### 求解器与档案

正式 v0.3.7 的 CPU、共享 Study 与主线 GPU 使用已合并的 Core PR #51 固定提交 `de712efa690186c597960b72b5c96f7409a2d048`。v0.3.8 存储源码 pin 为 `d3d7830221c168f8500e548cf7599d80393da78f`，共享 Study 源摘要 `f9263d14fe47132c3e6fb8551451b9e4c578daacd869071cf6c2d75b1df89cce`（107 个跟踪源文件）。此 pin 修复了 CPU valued Full/Standard/Compact 归档来源哈希未写入 manifest 的问题，来源绑定必须在原子发布前通过；实际旧候选的 Windows Full 失败记录仍有效，修复候选须重新验收。传统兼容 Worker 仍按组件锁独立绑定。候选的 direct storage 能力必须经过真实 stage 的已认证 CPU/GPU producer probe、exact manifest 和运行校验后才能出现；不能从源码存在或旧 directFull 标志推断。v0.3.8 的工作台在已认证 producer 支持时，GPU Full/Standard/Compact 默认直接生成所选档，不先写 RLP；不支持时须明确选择旧版兼容路径或 RLP。CPU 已认证 8/16 位训练表默认原生宽度无损冻结，32 位或用户取消时使用原始 FP32 临时策略。普通新保存不默认增加独立全树 FP64/BR 审计；策略优先档明确延迟值，旧档和显式 RLP 语义不迁移。本轮仍未证明新的宽树训练性能或 Windows native-GPU/CPU 六路径全量实机验收；一般交付仍遵守 [原生求解器更新说明](desktop-solver-upgrades.md) 的统一真实交付门，上述一次性发行例外不变更通用门禁。
### 历史候选 — storage performance（当时未发布）

Core PR #53 merged at `1341c936a808b13ddab8c2ec10dd60142955f555`, tree `d71aaff57a712a4ba937fef5f611b8a2e8ff8857`. The next Product source pin binds CPU and resident/shared Study to that exact commit; Study SHA-256 is `ad6594ac2d92164668d34f3cbbc635eaaa080424ad85b8f88ad4a97537bb8174` (111 tracked files). This supersedes the 0.3.8 source pin only for future builds. CPU flop fresh defaults to policy-first when the staged capability proves it; other modes remain available, EV/EQ is evaluated on explicit UI demand, and old valued archives keep their format. A new signed distributable, hardware GPU storage gate and full lifecycle are not implied.


### 历史候选 — Lightweight chance-navigation（当时未发布）
Core PR #54 merged at 6ae58a2194522b48e9a3520bed7b927476239011, tree 89b361015b67e8593c1b1aa0f26ef05bcbf93f91. The CPU, resident and shared Study pins now select that exact commit; source SHA-256 bca0f1c3d902d46845c108f5a8e0d4205e8c2649f5c1200f95181b0625b0b3df covers 112 tracked source files. This extends the #53 performance candidate, not the historical 0.3.8 release. The chance-menu/1 reader protocol provides legal ordered cards and exact probabilities from parent reach without reading child strategy/EV/EQ; legacy readers negotiate the full-report fallback. Explicit chance reports continue to provide complete EV/EQ/strategy evidence. Source and host-only capability validation are not real GPU or signed lifecycle acceptance.

### 历史候选 — policy-only cutover

The prior policy-only proposal and capability gates are retained as historical design evidence: [policy-production-cutover.md](policy-production-cutover.md). The archived candidate and its incomplete gates are not independent proof of what shipped in v0.5.0. Check the current release statement and the actual target runtime above.
