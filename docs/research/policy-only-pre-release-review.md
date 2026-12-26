# 新策略存档切换：发布前证据矩阵（2026-12-26）

**状态：候选审查，不是 RELEASE PASS。** 本轮增量记录精确提交、联合源审查和限定夹具的真实执行记录；无用户大树重训、付费模型、正式整机安装或发布。用户决定所有新求解默认且仅保存完整策略，EV/EQ 打开后自动固定策略求值。旧文件不主动删除，未知输入明确拒绝；不要求逐代旧格式写读兼容或旧安装降级兼容。这不是放松新格式完整性、身份验证或新安装可用性的理由。

与[性能门](solver-end-to-end-performance-gate.md)、[退役入口](../design/strategy-writer-retirement.md)、[数据决策](../design/solver-storage-decision-2026-12-25.md)、[保存事故](../postmortems/2026-12-25-valued-writer-retirement.md)一起读。表中 **实际** 指在指定源候选的小型公开/合成夹具上已经运行，**源级** 指代码、合同或局部测试证实，**待验** 指不可推断为通过，**边界** 指本版不宣称的功能/契约。实际执行与独立审查不是同一个概念；本审查不重跑已存在的等价夹具。

## 1. 证据身份与待合入队列

| 证据/提交 | 实际已观测 | 不能继承的结论 |
| --- | --- | --- |
| Core 正式基线 `324fede95477a131e509f14faf54f5a1fbcf750d` | 旧 reader / 研究原型作为历史基线 | 尚无新策略 CPU 全起始街及专用 GPU writer 的正式产品 pin |
| Core `9f0611c5fb5da7125436c6c0d2e283b7ec4d36d9`, tree `2dba9bf32dd391fe86b2915ea14e1a0678ba3985` | 专用 GPU native policy、CPU全起始街、fresh/resume、真实 OS dangling-link 反例修复；Product 夹具实际调用此 host | 非 Windows CUDA device/native binary 证明；CI/合入另验 |
| Core `fa8e54ed1540fe869bc6633d2a3eead2a10df43e`, tree `03920a521dcbeca6d50c23548a6886607db28598` | 含9f与 bounded river NodeLock；`study.test_policy_lock` 3/3真小host；固定CI集合36个唯一项的收集检查 | 不等于多街大树锁、真实GPU训练或已运行远端CI |
| Product `104281671c3c995d125bbf89634b6c9bd7229655`, tree `8cad4517fa79608404127b31c09fa67348fa9cd8` | TS；26/26（无跳过）实际小Core host fake-device保存/读取/值、CPU turn/river、旧入口拒绝、四个进程退出点与独立认证恢复 | 真实安装的 CPU/GPU 生产训练、宽树、物理断电未由这些证明 |
| Product `bb3582cb0b4ba425d4a17cc53fa6e10ebdbe3fcc`, tree `fe2191d55194b818554b48ab641c3985018b8ea7` | TS；17/17实际公开小NodeLock/CLI/MCP/恢复、审批及边界 | 非正式Windows安装握手；未证明其他待合入 lane 的联合状态 |
| AI Phase1 `5732ca0a02849ce3a51b0c04485b7cfe4afc610e`, tree `c04a80844495480935a1d75ad3fbe0f67a037b5c`（base 64490b4） | 作者确认120/120相关测试；公开同源 Policy/Full、小 native host、Product HTTP 与 loopback scripted provider；同物理节点 EV/actionEV、策略-only无授权值读取拒绝、AI 超时不取消 UI | EQ 此轮为同源 Full oracle 测试适配而非新 Core EQ；无付费模型或真实用户问答；未见联合分支 |
| 后台/按需值 Core `90183a07fa778b4d246a3b1a624a9ee191d28fe2` | 作者确认真 native small14/14；Product未提交阶段3公开87,967节点3/5 policy/full HTTP1/1，根49/49，UI/AI共享worker访问 | 未提交 Product 状态只作独立观察，不作精确候选通过；不存在已证实整树后台物化，更无正式 package pin |

### 联合候选追加证据（仍未发布）

| 精确候选 | 真实执行 | 不能冒称 |
| --- | --- | --- |
| Core `942c48ea7ab428d62158364f14d1e8010fd4b0cc`，tree `0cf12c1ab76bb19fa63fba3859d7d75a3a288921` | 18/18 定向 host/native/public tests，已编译 C++，固定官方集合收集 47 unique；包含专用策略 writer、窗口锁、独立 EQ/hybrid | 远端 main 或官方 CI 未通过；未编译实际安装版 Rust/CUDA |
| Product `d6e12a5b77f247bd5242de34472a6cc2af468b32`，tree `6a974fb9cd1d34b91b1569f1455cbb7399f2d451` 与上行 Core | 独立 Windows 真实公开小档 hybrid HTTP 2/2，根 49/49 档组；同一个真实 worker 的 UI/AI EQ、EV、资源负例；冻结派生窗在双能力 host 中根/EQ-only 拒绝、零 hybrid subscribe、正常窗 combined EV/EQ 真实方法 | 根 49/49 不是整树物化；非正式安装版本；未重测宽 8M |
| Product `1de44f43aaaef868996fcb0d9283d20d2a7aec9a`，tree `041e4f3ab6ffedba66e2cd57547a620e6a953aab` | TS 与 10 个定向合同；独立干净前端构建、8/8 浏览器实际渲染（3 份真实 native 数值捕获渲染、其余合成交互与恢复，包含 window no-hybrid 负例）；共享严格状态 schema；新协议仅按实际 reader 宣告；stage/pack 新依赖声明及正负合同 | 捕获传输渲染不是最终安装态 Windows native E2E；尚未生成同源 staged binary |
| Product `c6c0d2ddb2b1728b3197be6b68f5dd1097269be2` | 新增 CPU 冻源恢复精确游戏/策略/目标校验，7/7 合同；本地限定公开已冻结 window/root 双 host 1/1，真实状态字段、严格拒绝 EQ-only/root，选中点数值正确，未训练 | 不代表真实 CPU 首次发布完整生命周期；后续候选仍需确定性组合回归 |

实际本地官方等价命名源门发现新 Range Studio/策略 UI 浏览器文件未登记，拒绝通过；登记4个现行 journey 并扩展 inventory 回归后，真实13/13定向与UI命名组64 tests/19 named anchors 通过。新策略存档、stage 源闭包、恢复精确身份、Range Studio质量、AI lineage、UI状态纯合同进入现有 fixed source gate。独立native/浏览器真实夹具门仍分离。

阶段记录以所列独立源候选为准，后续安全修复和 AI 能力范围修复还需作者实际交付后纳入。当前正式 Core 仍未合入；Product 的源 pin 不得在官方具名 CI 合入前替换。G0/G1/G2/G11、代表性固定源端到端成本与设备门仍未完成。

所有候选均非本次已公开发行。发布负责人只有在可访问候选对象的 commit/tree/base 和 bundle 实际验证一致后，才将对应 lane 记入联合证据。未提交工作副本、不可恢复对象与只报哈希的记录不是可发布输入。如果后来修复或整合改变 tree，按变更影响重验；不能把上述计数相加成最终门禁总票数。

### Windows 主机与 Product 运行时联调补记（2026-12-26）

[Core #56](https://github.com/tyRant-yun/AskSolver-Core/pull/56) 的 `942c48ea7ab428d62158364f14d1e8010fd4b0cc` 在基线 `324fede` 上通过 [solver-correctness](https://github.com/tyRant-yun/AskSolver-Core/actions/runs/51884538479) 和 [evidence](https://github.com/tyRant-yun/AskSolver-Core/actions/runs/51884538455)。Product 运行时代码取自 `c89fd81afe4d7f1b732a505f9d4d858aa243c571`。本次显式配置候选读取器，正式 CPU/GPU 合同仍固定旧主线。参见 [PM-012](../postmortems/2026-12-25-valued-writer-retirement.md)。

| 观察 | 实际结果 | 限制 |
| --- | --- | --- |
| 公开微型输入的原生直写 | Core 的 test_compact.FRAME、CurrentPolicy.frame(4/5) 和 test_resident_layout.fixture()。Rust Packed16 翻/转/河与 CUDA DCFR E6M9 翻牌共四档。策略先读，双席 26 组路径与同源 Full 对比，EV、动作 EV、EQ 误差均不超过 2e-6。 | 各 4 轮，GPU 半 NashConv 为根池 33.6598%，未达 0.1%。输入不同，禁止比较后端速度。 |
| 真实存档及恢复 | 四份副本均通过运行时目标绑定、目录登记、重开和根数值对照。河牌在 after-archive 强制终止子进程，重新认证后仅登记一份。GPU 经 publishNative 登记。 | 未经完整安装版启动，未验断电和正式设备租约回收。单独从 CPU 冻结源重写时策略字节相同，清单键顺序可能改变，必须绑定新回执。 |
| UI/Agent 服务与文件系统 | 原生与协议组合首轮 26/29。三项差异定位于一次异构 EV 归约和两处派生摘要。定向复验 3/3。根任务实测 49/49，AI 与前台可共用 EV 作业。 | 仅脚本服务商，未测真实模型、最终安装态渲染、宽树性能。根任务完成不等于全树值已物化。 |

复验保留原始冻结档。跨引擎 EV 只容许相对于参考值的两倍 Number.EPSILON，零、缺失和同一读取器重复值仍精确比较。河牌响应档从 2943 到 2944 字节，单独解码确认仅 unlocked 的两个半 NashConv 数字末位有差异。校验各自真实清单摘要、完整策略载荷和其余字段。实际运行时继续按精确文件身份鉴权，不接受近似摘要。

## 2. 核心门禁（阻断新策略版默认发布）

| 门 | 正式路径与不变量 | 已有证据 | 联合版本上最小剩余验收 |
| --- | --- | --- | --- |
| G0 候选与 pin | Product/Core 真实远端 main，以及实际 worker/evaluator/Study 模块 SHA与编译构建回执；release tag 绑定精确产品树 | **待验**：Core合入/远端CI及安装包未得到 | 核对联合 HEAD/tree/组件入仓与 exact named CI；Rust/CUDA native 实际编译，真实 cold capability probes；拒绝伪造/平面旧cap，确认四个window模块封装与hash |
| G1 CPU 新算 | `contracts/solver/storage-target.ts`，`runtime/engines/compact-trial.ts`；明确 policy-only和起始街证明，flop/turn/river 均保持原 GameSpec、完整树策略及拓扑身份，失败不回落 | **实际+源级**：专用 host小档，turn/river实读；旧 capability拒绝新街 | 安装产物CPU原生 tiny公开同一场景，三起始街各走真实预检→训练→策略保存→重开，确认确实只有策略/必要索引和非零合法权重；不跑宽树重训 |
| G2 GPU 新算 | `runtime/engines/resident-flop.ts` 专用 direct-policy writer，GPU策略编码由 exact encoder pin认定；flop/DCFR 支持边界、质量/VRAM/host准入 fail closed | **实际+源级**：真实 host 按 fake-device fixture产生正确策略;不是CUDA训练 | 安装产物实际 NVIDIA tiny flop CPU/GPU合法树对照（同 GameSpec、明确算法/精度），GPU freeze→archive→catalog→冷开→按需值。采样实际D2H、VRAM/RAM、临时文件、训练质量、保存阶段；无GPU机明确能力不具备而非默默CPU |
| G3 旧生产写入口 | GUI `storage-selection.ts`、CPU legacy `/api/analysis/cpu-study`、GPU `archive/evaluate`、native-recover、agent solve/lock、老偏好、重新求解、前端直接请求皆需 policy-only；旧 research/evaluator 可保留，不能逃过正式产品守门 | **实际** 1042816 真实 HTTP 多个旧目标在工作前拒绝；bb3582c 约束路径拒绝不支持模式；wire `mode=compact` 只是底层兼容，不等值档 | 对合并的真实 installed server 全入口做小负例：省略 target、旧3种/RLP、旧复原/偏好、旧客户端、篡改preview/qualityAudit、新 GPU unsupported street。断言没有旧 writer 启动、没有新值文件/用户数据变化、返回可定位原因。查看公开CLI/MCP工具同样约束 |
| G4 数据身份与独立验证 | `policy-publication.ts`、`managed-studies.ts`，fresh reader index/root + frozen source/game/topology/physical policy SHA 与同文件身份；不自动全树数值审计；uncertain/import 全策略认证而非 EV replay | **实际** 26/26：真实 reader、身份前后、tamper、pending journal；旧无identity拒绝 | 用最终 Core实际 producer 生成公开策略，fresh 同源/不确定恢复分别记录 writer-index/full-readback。针对错map、source/receipt/manifest、篡改同大小块负例；验证根索引和实际抽查叶，不把新鲜保存变重复重型估值 |
| G5 durable publication / 源关联 | 同目录 exclusive journal、flush、非覆盖link、catalog提交、commit marker；archive与catalog认证后才能 retire native/freeze/lease；重开必须恢复真实完整身份 | **实际** 1042816 四个进程 checkpoint 退出；合成 ENOSPC、取消、未知目标与同大小替换；Core real dangling-link（PM-013） | 最终 Windows installed worker + catalog 以已冻结tiny源实际中断一次，然后选择恢复（不重训），确保只能一个成功登记，源在ack前不丢，之后只退役本人确认证据。低空间可用 fault injection + 实际限额拒绝；不声称物理断电验证 |
| G6 strategy-first 读取 | `PolicyArchiveReader`、`archive-query.ts`，未完成值时策略/reach立即可查、chance只菜单不扫描后续街、已阻断/未计算/低频真实分离；以 board/actor/action/manifest/position 精确绑定 | **实际** 小host冷策略值deferred；既有旧路径延迟；**待验** 真实最终工作台浏览 | final build Cold open→根/转/河策略、chance菜单、快速换节点、旧结果不得闪到新节点；真实渲染 ZH/EN、标准及常见小屏，抓首个策略与当前值的单独时序。不要用 mock API或全图预设值 |
| G7 固定策略 EV/EQ/actionEV | 只能查询同一冻结完整策略的物理节点，值口径（bb、行动承诺/退款、双方价值类型）、未知 null、进程超时/取消分离、缓存 identity，不重训 | **实际局部** 1042816 policy host metrics；AI 5732ca0同源 oracle，EQ非新host完整链；Core90183a native小测 | 同一 final Core+Product 小型公开fixture 独立 Full/可精确 oracle 对照 EV/EQ/actionEV、阻断及低 reach；采样 UI与AI同节点同unit，冷暖值、并发和取消分层。确认不触发 solver train；误差以已定义容差，而非只比较显示取整 |
| G8 后台值恢复 | 可选/自动有限后台：可见节点优先，队列/预算/暂停/取消可观测；固定 identity 与进程恢复决定是否复用；既不能假造“全档值已恢复”，也不能把根值的下游归约当物化每节点 | **待验** 90183a 有native evidence但Product阶段3未提交，整树后台物化尚无证明 | 首先判定本版是否承诺后台全覆盖；若承诺，验证实际进度、调度、取消/重启和缓存版本，不允许后台阻塞首策略或占掉新计算预算；若仅自动可见节点，明确对用户不承诺其余节点后台完成，经负责人明确接受 |
| G9a NodeLock 真实生产保全 | `policy-explicit-river-window/1` 与原 physical policy不同布局，来源/参考game/path锁定、审批前禁止执行；真实派生完整策略档→独立认证→catalog→按需值；旧 writer不回退 | **实际** fa8e54e 3/3 host；bb3582c 17/17，0.25/0.75 manual及 aggregate、实际 derived 2,943B，CLI/MCP和window journal恢复 | installed UI真实原策略river决策→改频→预览授权→启动→冷开派生档/对照 EV/EQ；原档SHA不变、取消/重复提交、非原档/异node/预算拒绝，实际window capability sealed，并透出 CPU-only/exact reference支持边界 |
| G9b 多街与递归锁 | flop/turn作为锁点/大树约束、递归派生锁、GPU约束训练不在上述已验证能力中 | **边界**：本阶段未声称支持；若现有可靠产品能力削减，需明确用户决定而非隐藏按钮 | 实际功能矩阵与文案；若纳入本版，则真实 Core对应新能力、Product路径和实际UI单独验。未完成不得用改树冒充锁，未授权不默默切旧writer |
| G10 AI fresh solve 与工具 | `runtime/research/service.ts`/`policy-solve.ts`、`runtime/agent/client.ts`，审批范围、preview identity、同一 NodeLock/solve 持久job、idempotence；策略-only问题不擅算值，terminal/pending/errors实义 | **实际局部** bb3582c 真实 loopback CLI/MCP job；5732ca0 scripted provider/权限精确、source 阶段证据 | 合并最终后用同一个公开研究真实工具端到端至少一次 AI start/run/reader，错误/拒绝/取消不发起作业，独立CLI/MCP合同；对于模型输出语义采用当轮授权的真实模型试用或明确未验，不能把脚本等同模型质量 |
| G11 一致性与安装 | `desktop/stage-compact-trial.ps1`/`pack-compact-trial.ps1`，新读写模块、CPU三街、GPU独立writer/lease SHA封装；manifest/index与签名不可被伪造；清洁标准/离线安装和文件不变性 | **源级** bb3582c打包守卫；旧runtime身份相关事故记录 PM-002/009 | 首次引入持久化/运行时策略属于高风险路径，必须 exact staged binary与签名后安装/使用/退出/重开；相邻正式增量及完整签名载荷基本链路、实际版本和旧研究文件所在目录保持；不测不相干历代完整升级矩阵 |
| G12 故障/错档/状态 | 取消与丢回复不可重复计算、未知/不支持/损坏明示；用户数据先持久可见再清理；没有既有旧档删除权、旧reader兼容不是强制 | **实际** 1042816/ bb3582c 重复、cancel、未知journal负例；旧不支持reader拒绝 | 以最终真实运行测试 pending/cancel/error 状态与重开路径，确认导航/恢复入口可找到，失败留下源和明确操作；不开放错误的跨版本cache，不试图修复实际用户档 |

## 3. 性能证明不等于功能门

- PM-012真实CPU688秒/GPU207秒揭示的是旧值档工作，并非新策略-only端到端速度。不要重跑历史大树训练：先固定一个公开旧冻结源或已有公开文件，复用相同逻辑策略和拓扑，测新写入、首策略、冷暖EV/EQ/actionEV、chance导航、资源峰值、临时磁盘及恢复。新旧保存语义不同必须明说；报告分别列 training/freeze/index/encode/write/fsync/publication/open/value，时序重叠不简单相加。
- Core/Python小夹具是 correctness/contract；真正的CPU/GPU tiny installed flow是 runtime/capability/pack；公开代表性固定宽来源是性能。三者分层，不要求全套真实训练反复执行。若没有宽输入证据或设备不足明确限制，不能以小夹具速比或过去的CPU/GPU耗时宣称大树性能已通过。
- GPU worker预估、CPU/GPU内存准入、实际 writer count与独立数字精度审计不同。默认只策略、不复算全树数值，不等于省掉策略索引、SHA、原子登记、资源准入、必要的数值对照或真实故障恢复。
- source-only 文档/单个 UI 变更按影响选择测试；本次存储格式、原生能力、生产者/读取者/恢复/权限与版本绑定均有实质变更，不能以浅层UI替代这些制定的 gate。所有 actual 的回执应绑定联合候选；相同 tree/base/fixture的可验证证据才能复用。

## 4. 交付次序

1. 核对各独立 source及其可恢复身份，合入 Core 后封装同一 exact 工具链并通过源门；合入 Product 前验证其实际 pins，独立lane未提交/不一致候选不进入发布。
2. 在最终候选运行 G1–G5 的真实tiny最小链、G6–G10 的公开fixture、权限与渲染；代表性宽冻结来源做成本核对，记录不适用项与明示边界。重复测试只覆盖变更范围，保留失败→回归证据。
3. 完成签名与 G11–12 冷启动/再开/更新；前台首策略可读、值异步、异常可恢复，必要步骤未证即不声称正式默认通过。任何例外需写明具体未验、风险与授权，不得作为长期规则，也不得削弱数据安全。
4. 最终报告附 exact repo/tree/provenance、各 gate 的 expected/observed、通过/失败/不适用、已知性能范围、公开版本，外部链接仅在候选实际公开后添加。尚未公开的提交只以可恢复版本记录，不伪造 URL。

[返回性能验收](solver-end-to-end-performance-gate.md) · [事故目录](../postmortems/README.md)
