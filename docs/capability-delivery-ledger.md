# 能力对照与研究交付台账

先问“**哪个入口，在什么输入下，调用哪个实际 worker，能拿什么证据证明**”，再说“支持”。Core 上实现了、产品 main 已集成、用户下载的版本能用，是三个不同结论。本表是跨层声明的入口，不取代运行时的 admission、版本清单、原始测量或发布验收。

- [能力清单](../contracts/delivery/capabilities.json)：按功能 ID 分开 GUI / Agent、CPU / GPU、原始 RLP / 有身份的 Study。每行含产品入口、worker 和 Study 来源、合同、具名回归、证据、能力边界、负责人角色和下一步。`research` 仅表示有可追溯的研究或契约问题；`unsupported` 是特定入口不支持；`integrated` 是源码/产品接入证据；`released` 必须写明覆盖范围、准确产品 SHA 和正式 tag。旧版支持不等于新 pin 已发版。
- [研究交付台账](../contracts/delivery/research-ledger.json)：按独立成果而非分支数量登记。每个检查点绑定仓库、完整 commit、该提交里存在的文件及恢复范围。covered 不要求原提交是 main 祖先；partial 不代表全部优化保留；local-object 不是跨机备份。当前登记的是 12/24 审计涉及的一组高风险边界，不宣称覆盖所有源码。
- [跨机恢复工件清单](../contracts/delivery/research-recoveries.json) 是研究台账的补充：以可恢复成果而非本机工作树名字登记原型/明确候选，绑定精确基线、文件名、长度、SHA、原型/候选状态及下一步。清理/换机前在实际持有工件的目录执行恢复核验；工件可能按授权单独转移，本表不宣称公开远端已存所有包或主干已合并。
- 对照当前发布包时，[产品版本证据](current-status.md) 和 [正式发布门禁](windows-release-updates.md) 才能回答用户装到什么。实际包的 CPU 可执行文件与共享 Study reader 可能来自不同 Core 提交。不能只看组件快照，不能把 E6M9、老版 river FP16 与存档压缩混为一谈。

## 每次改动怎么用

1. 找到受影响的能力行。新入口、不同格式或新后端只支持部分功能时，分行记，不扩写旧能力。改 worker pin 后复核来源、影响到的合同/测试，更新 reviewedPins；不要仅复制新 SHA。更新后将 PR 或不可变源证据关联到验收项，写清通过范围和仍不支持什么。对应变更尚在开发中时，不提前标记已集成。
2. 运行 `node --test tests/solver/capability-ledger.test.mjs`。它会核对 JSON pin、实际规则/运行时 pin、回归入口和不可变证据格式，并拒绝无回归的“已接入”、无 tag 的“已发布”。该门禁不联网，**不等同于执行行为回归**。用 `node scripts/check-capability-ledger.mjs --changed BASE_SHA HEAD_SHA` 输出受涉及文件影响、需要人工复核的能力（两个完整提交 SHA）；不因只动注释就重测大树。
3. 阶段收口或清理分支前运行 `node scripts/check-capability-ledger.mjs --history <Core目录> <Bot目录>`。它逐条用 Git 对象验证 commit:path，检查声称在 main 历史中的提交、核对历史发布 tag 的目标。临时离线或浅克隆缺对象也会失败；先在持有完整来源的工作区验证。它不切换分支，不推送、不删除。要恢复单个文件，可在指定仓库执行 `git show <完整提交>:<文件路径>`。local-object 在跨机前还需持久 ref/bundle 和另机恢复检查；此检查不保证远端长期保留。
4. 有真实打包候选时运行 `node scripts/check-capability-ledger.mjs --payload <解包的产品根目录>`，复用现有包装/对应源码证据检查。不得以此替代 UI 实际操作、GPU/CPU 行为回读、签名升级与回滚、正式发布证明。没有验证结果不升级状态。

### 跨机移交与防止研究冷藏

- 明确到交付粒度：源码候选、已验实验、事故/决策和正式发行是不同状态。优先远端可达的精确 commit:path（现 research-ledger 中已有自适应菜单、Bot Windows pipe）。若原提交不可恢复但原补丁完整可用，记录新恢复提交与原 base，不能把两者冒充同一SHA。无需为了历史恢复百个工作树。
- 目前 Range 反击/慢打权重、domain memory、group display、provider registry 有已核验独立载体；release operations、存储退役文档、生命周期 fault候选亦登记可恢复工件。后续统一评审仅按真实现行主干差异接入，已被覆盖的候选不重复 cherry-pick，缺失来源记录明确阻碍。Go backend 与河牌局部重求解目前只作研究/ADR计划，不造伪提交来填表。
- 交接命令：node scripts/check-capability-ledger.mjs --recoveries TRANSFER_DIR。目录应由用户/维护者持有精确工件。检查文件为普通文件、受限大小与SHA、基线对象；Git bundle verify＋准确ref/head、gzip patch完整解码SHA＋隔离临时 Git index 的 apply --cached --check（不应用工作树）、独立 archive仅外层字节认证。返回 productAcceptance:false。缺失或篡改失败，不自动下载/推送/恢复；先从授权备份获取。归档内源文件不因为 outer checksum 就声称已恢复。只在移交/清理时执行该可选 gate，普通PR仅校验清单结构，不要求每次搬运原型文件。
- 历史 GPU price-profile 暂停记录的旧 stash/第三父对象不能在换机后当然存在。若现仓缺失原对象保留可见 blocker，旧迁移整库 bundle另行恢复验证，不能以“历史记录存在”证明已保留全部原数据。已合入的功能继续使用现主干，不激活过时路径。
- 工程事故以 [postmortem索引](postmortems/README.md) 聚合：发生新的可证实事故先记录实际版本/触发/证据、取舍、为什么旧门失败和新的可执行预防。PR中明确 know why/how，相关历史实验不外推产品能力；后续恢复 owner、next、恢复证据随实际推进更新。未核实候选不能 upgrade 为 integrated/released。
## 值得重点复查的两个反例

- CPU Full 的分阶段计时进入历史，但两种拷贝/暂存优化后来撤回；`git branch --contains` 不能证明当前更快。恢复或宣称性能收益前要有同规模比较及输出一致性。
- 清理遗留的 profiling stash 时，暂停证据位于未跟踪文件的第三父对象，不在 stash 根。在丢弃引用前用台账中的精确对象验证内容，不能只写“在 stash 里”。

## Stage 2 acceptance boundaries

The mandatory positive Product gate now includes the capability ledger plus cross-platform cancellation/replay, explicit jam, independent CPU raise and Study/node availability contracts; the original 30 anchors remain. Windows-specific launcher verification and pinned Core legal-action verification are separate targeted gates, not skipped mandatory tests. The latter uses the exact Core Git object, and does not start training.

Only a compatible RLP converted into a receipt-bound Study is available for coach context; raw RLP direct reads are unsupported. Explicit GPU jam-any is not a depth-specific jam. Node Lock is exposed only for eligible managed river decisions, while normal CPU solve does not depend on the optional lock service. Linux is an opt-in research worker (WSL x86_64 tested); macOS is not enabled. A successful local capability check is not evidence of a packaged release.


## Historical storage P0 source review (v0.3.8 baseline)

The reviewed CPU and resident source pins are `d3d7830221c168f8500e548cf7599d80393da78f`.
The shared Study source digest is
`f9263d14fe47132c3e6fb8551451b9e4c578daacd869071cf6c2d75b1df89cce`.
The digest was recomputed from the exact Core Git object using the stage source
selection (107 files). The separate `reviewedStudy` field binds it to the
resident Core commit and the actual runtime pin; it is not a Core commit ID.

A staged Windows CPU Full attempt against the preceding source was correctly
rejected: its immutable archive manifest lacked `physicalPolicySha256` even
though the receipt carried it. Corrected Core binds the actual consumed physical
policy into the immutable manifest in both Full and reduced valued routes.

The independent controlled-frozen host oracle at that corrected source accepted
six actual valued storage outputs with complete byte/semantic blocks,
exhaustive raw/quantized strategy comparison, sampled independent EV/EQ/action
EV and independently enumerated root best response. It verified all six actual
archive manifests against their corresponding frozen receipt object, canonical
receipt digest and consumed physical policy digest; eighteen separately
authenticated missing-field negative archives were rejected. It verified root readback
before final publication and retained source on error. Both CPU and GPU
fixture producers reused one immutable logical policy each; GPU fake pulls
and CPU synthetic source receipts are **not** native hardware measurements.
The prototype status of the newly changed valued storage routes is explicit:
the earlier PR135 small-width GPU evidence belongs to the **previous** route,
not the new GPU native direct writer. Historical UI/lock/legal-action
acceptance statements retain their original release/code scope, not a claim
that a new Windows package passed. Actual staged CPU/GPU Product routes and
signed release still require the complete [six-path gate](../scripts/storage-six-path-gate.py).

## Storage latency optimization source review (unreleased candidate)

Core [PR #53](https://github.com/tyRant-yun/AskSolver-Core/pull/53) merged at `1341c936a808b13ddab8c2ec10dd60142955f555`, tree `d71aaff57a712a4ba937fef5f611b8a2e8ff8857`; the committed source selection is 111 Python/C++/header files, digest `ad6594ac2d92164668d34f3cbbc635eaaa080424ad85b8f88ad4a97537bb8174`. The CPU, resident and shared Study pins now select that candidate. Policy-only and valued Full/Standard/Compact frozen archive wire/semantic parity was verified in both directions, not hardware performance or a signed publication. Existing native storage protocol remains `asksolver-storage-target/1`; historical receipts remain bound to their own source identities. See the exact-source stage receipts and existing six-path production gate before distribution.


### Lightweight chance-navigation follow-up (unreleased source)
Core PR #54 merged at 6ae58a2194522b48e9a3520bed7b927476239011, tree 89b361015b67e8593c1b1aa0f26ef05bcbf93f91. The CPU, resident and shared Study pins now select that exact commit; source SHA-256 bca0f1c3d902d46845c108f5a8e0d4205e8c2649f5c1200f95181b0625b0b3df covers 112 tracked source files. This extends the #53 performance candidate, not the historical 0.3.8 release. The chance-menu/1 reader protocol provides legal ordered cards and exact probabilities from parent reach without reading child strategy/EV/EQ; legacy readers negotiate the full-report fallback. Explicit chance reports continue to provide complete EV/EQ/strategy evidence. Source and host-only capability validation are not real GPU or signed lifecycle acceptance.
