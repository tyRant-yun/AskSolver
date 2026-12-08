# 独立 Solver 首版验收：2026-12-08

本包唯一验收记录。分支 `codex/solver-study-v1`，基线 `a3fee2939984c1baa118f10dd3e9780e80df4e94`，开工工作区干净；Windows / Node24.15.0 / 固定 Rust1.85.1。实现提交 `2239131`、`787e9a7`；兼容修复提交 `4dc659e`。S00–S05有限覆盖首版已完成，功能已冻结；下文分别列实际结果与未执行专项。

## S00：实际能力与来源（完成）

能力/缺口、旅程、职责与兼容合同见[任务包](solver-study-v1-2026-12-08.md#s00-源码核对2026-12-08-执行聊天)。没有沿用历史“缺原件”的结论，也没有扫描/加载17份大解。

| 资产 | 本轮实际证据 | 产品能力与边界 |
| --- | --- | --- |
| `pio-pack3-20261130/raw/100bb_25x_Limp.cfr` | 78893454 bytes；原生 `query-cfr` 校验 SHA256 `2ee5511cefb6fd95023a569aaec25b8abc54095c3ecbf96238665dd6619f1e57`；实际查询 AA 候选混频、分页到达范围 | 已接入只读来源库与分支/组合导航；候选语义未认证，费用未知，EQ/行动EV不提供；原始缓存不当EV |
| 自建转牌双组合/方固定解 | profile4，公牌 `2c 3d 7h 9s`，根底池2bb、有效后手5bb，双方混合输入含37.125%/50.125% | 独立求解、全范围/组合/双方范围查询、完整48张本节点公牌报告、命名保存、备份与重启 |
| 自建翻牌单组合/方固定解 | profile5，`9h 8h 2c`，OOP `JhTh` / IP `AcAd`，三街过牌树 | 同一个不可变解查询45张条件可发转牌与其中一条路径的44张条件可发河牌；联合阻断后的概率总和均为1，EQ回代与直接父节点一致 |

来源证据 `.artifacts/solver-study-v1/cfr-query.json`。其他16份来源未逐项核验/查询，不宣称产品全部接入。损坏测试文件只用于拒绝门，绝不进入真实来源清单。

## S01：独立目录、输入与恢复（完成）

独立研究有自己的 `study-*` 身份，不要求手牌、报告、训练或Bot。旧 `research.origin` 保持原合同；`RealState.studies`、`rangePresets`为可选字段，旧数据继续读取。复用同一 DiskStore journal、制品、备份、权限与UI/MCP业务服务。

目录按页返回摘要，不传草稿全文/原生树；场景信息从固定引用派生，绑定HU规则、OOP/IP、无抽水假设、范围/树、金额/输入身份、引擎/型号、质量、覆盖、缺失原因、固定解及复制来源。CFR来源有独立哈希、深度、费用未知和能力清单。缺失原生文件在目录标为缺件，损坏文件打开失败，其他条目仍可读取。来源路径只在服务端固定清单中，组件不读本机路径。

保存后刷新/重启仍打开同一独立记录；版本冲突明确拒绝。真实新解随备份导入恢复，错误输入/解绑定、损坏身份、缺引用、缺件/损坏blob均被拒绝，恢复原bytes后原解hash不变。默认用户工作区全程未读写。

## S02：范围/树编辑与真实重算（完成）

补齐拖动赋权、文本导入/复制、工作区命名范围预设、清空、50步本次编辑撤销/重做、双方交换；保留具体花色与小数权重。支持 `AA`、`AKs:37.125`、`AcAd:100`，权重为百分数；不支持 `+`/区间语法，非法/重叠/等价重复组合明确拒绝，不截断。

配置区与研究区可切换；复制固定解后修改双方范围与合法下注尺寸，创建新输入身份和真实作业，完成后显示对应新解。原case/spec/solution固定引用保留，原解没有被改写。研究名称独立于求解输入，单纯改目录名称不会使结果失效。草稿结构与JSON菜单在边界验证，输入文本允许保存为待修正草稿。

## S03：节点策略与组合筛选（完成）

复用固定解分页矩阵、行动条、组合频率/EV、双方范围与权益/EV曲线。新增确定性的最佳五张成牌、重叠听牌、私牌花色、正频率行动与EQ区间组合筛选；同维OR、跨维AND。听牌结构与EQ强弱分别计算，没有把低EQ称为诈唬。

筛选只影响显示及明确标注的所选统计，保留完整范围分母与原EQ。行动条、完整范围曲线仍为全范围；动作构成分别显示类内行动率和行动范围中类别占比。阻断、范围外、零到达、缺数据和不满足筛选分别说明。另一玩家不按当前玩家的行动筛选，其原始范围/EQ计算基准不变。筛选身份绑定固定解、路径、玩家；保存恢复筛选，旧节点响应不能覆盖新节点。

## S04：同解转河牌报告（完成）

从真实机会节点按需顺序分页查询，支持取消、明确进度、按公牌/概率/双方EV/EQ排序、按牌跳转、返回报告起点、同解会话内缓存。保存的是报告路径/排序等浏览状态，刷新后可重新查询真实数据，不把客户端缓存变成事实权威。

报告明确区分仅排除已有公牌的牌域和引擎条件可发牌域；固定私牌可排除零概率牌，未返回的牌不另填值。全条件域均值按原生节点的双方联合阻断发牌概率加权，未读全、失败、未知或正概率零到达不计算均值。不同动作菜单逐行按标签列出，不按列号拼接。没有拼接不同局部解，也没有宣称全局GTO。

## S05：资源与数值边界（完成；并行实验未执行）

固定小模型及精确输入保存在 `.artifacts/solver-study-v1/native-input.json`，身份/逐行结果/时间/大小在 `native-evidence.json`。该次输入 SHA256 `15ed8e9141224664cafa9ac5309f9f49f2930be2122f8fc50a82802964c98517`；固定原生解 `7e93e8a68578464a8a27c46bf1815e4529b9f24a68e48b028883fc72b039d274`。固定Solver组件源提交仍为 `c445d67e9d8a3dcce14625a89f0fe2eeb7e5fd34`，原生报告的上游核身份为 `9d1509fe5077d019825f833eed04b16d342dfda1`。

| 测量（单次本机小例） | 结果 |
| --- | --- |
| 来源hash校验与查询 | 83.63ms |
| 产品作业创建到真实完成 | 99.99ms，100迭代，`budget-exhausted`，没有标为质量达标 |
| 原生报告分配内存/求解耗时 | 180560 bytes / 4ms；为引擎报告值，不是进程树RSS峰值 |
| 48张公牌、双方直接查询与聚合 | 1716.77ms |
| 原生制品 | 24843 bytes |
| 证据采集时Node进程RSS | 120438784 bytes；包含业务状态/缓存，非Solver进程峰值 |

重建后的exe SHA256 `1578a3508174f5b85b7cf9a1cf1e3c5962a2706dc973583fa49c254b0346f0a9`。产品Cargo锁定 `default-features=false, features=[bincode]`，本机上游Cargo确认Rayon为optional且在上游默认feature中；当前产品关闭它。没有原生源改动，不为UI另建线程profile；1线程/有限线程进程树对比未执行，未承诺加速、实时资格或线性伸缩。后续若做线程试验，须在源仓隔离版本、同输入同目标比较后再决定产品版本。

## 集成、持久化与合同检查

实现冻结后的Node命令：

```powershell
node --import tsx --test --test-concurrency=1 tests/solver/contract.test.ts tests/solver/application.test.ts tests/solver/turn-application.test.ts tests/solver/general-postflop-application.test.ts tests/solver/research-context.test.ts tests/solver/journal.test.ts tests/solver/file-artifact.test.ts tests/solver/study-library.test.ts tests/solver/study-domain.test.ts tests/solver/study-source-faults.test.ts tests/solver/study-native.test.ts tests/game/workbench-data.test.ts tests/game/range-distribution.test.ts tests/game/legacy-research.test.ts tests/game/solver-range-capacity.test.ts tests/game/client-revision.test.ts
```

45通过、0失败/跳过。覆盖旧河牌/转牌、当前profile8/9、真实来源、数学分类/概率聚合、新旧研究、作业取消/重试、缺件/损坏拒绝与备份重启。日志 `integration-final.log`。`npm test -- tests/runtime/journal-checkpoint.test.ts tests/runtime/recovery.test.ts`另13通过；`node --import tsx --test tests/game/test-infrastructure.test.ts`另7通过，含新浏览器清单、无匹配/全跳过/flaky拒绝。均使用系统临时目录或`.artifacts`隔离目录。

旧复盘最终门揭示固定解读取遇后台报告写入的版本竞争：固定输入不变时，范围客户端现在使用有界退避、每次新revision重试，只限固定解读取，仍可取消。新增真实HTTP竞争门在session GET与POST之间执行真实业务写入，验证恰好一次冲突后成功及已取消不再发请求；1通过，证据 `client-race.log`。

## MCP检查

`node --import tsx --test --test-concurrency=1 tests/mcp/real-solver.test.ts tests/mcp/real-restart.test.ts tests/mcp/general-postflop.test.ts`：4通过、0跳过，初次日志 `mcp.log`。覆盖全部真实工具注册/调用、独立保存、范围预设、权限、固定身份、stdio/HTTP共用工作区及profile8/9恢复。追加真实CFR成功查询后，单独复跑 `tests/mcp/real-solver.test.ts` 1通过（`mcp-source-final.log`），核对hash-verified-and-queried、候选未认证和行动EV为空；该工具的成功与错误分支均通过。

## 浏览器检查

`node scripts/test-first-round.mjs tests/journeys/solver-study.spec.ts tests/journeys/research-ux.spec.ts`在实现提交上新研究2通过、旧复盘1失败；精确失败为范围读取的`REVISION_CONFLICT`，已按上文补修复。新研究2项覆盖独立命名保存/刷新、无手牌身份、拖动/撤销/预设、小数往返、真实CFR哈希与分支、真实解下钻、组合筛选、报告取消/完整48行/排序/跳转/保存恢复、复制改双方范围及尺寸并重算。没有合成策略替代主旅程。

当前新研究证据目录 `.artifacts/test-runs/e2e-1796700699381-f0d61483-8c25-4200-8748-7555bc4bacea/solver-study`；隔离服务端口5217，逐文件独立数据，0skip/0flaky。截图 `independent-source.png`、`river-report.png`已人工视觉检查。旧复盘修复后单独复跑 `node scripts/test-first-round.mjs tests/journeys/research-ux.spec.ts`：1通过、0skip/0flaky，28.5秒。证据 `.artifacts/test-runs/e2e-1796700861972-0148a4f3-3bea-4c22-a5b1-581d33d646a8`，日志 `browser-compatibility-final.log`。本包浏览器合计3项通过；复用未受修复影响的新研究2项，不重复跑无变化门。

## 构建、组件与失败记录

`npm run solver:contract`已生成产品business schema，其余固定native schema字节不变。`npm run build`通过，保留现有>500kB chunk提示（非错误）；`npm run components:check`169份固定组件通过；`git diff --check`通过。日志均位于 `.artifacts/solver-study-v1`，不入Git。

初次集成失败如实保留：2个Vitest文件误交Node runner，随后用正确Vitest入口13通过；本机旧exe为12月3日构建，缺当前锁定源码已有的profile8/9命令，已用`CARGO_NET_OFFLINE=true npm run solver:build`离线重建，未安装依赖、改内核或改锁；重建后45项与4项MCP通过。浏览器开发期间的旧标题/异步保存等待断言已纠正；全部失败日志保留，不以失败运行中的部分通过当最终通过。

## 本地提交、未执行与后续边界

- `2239131`：独立研究身份、目录/恢复与真实来源只读入口。
- `787e9a7`：范围编辑、组合筛选、来源规范化、目录摘要和同解报告。
- `4dc659e`：固定解读取版本竞争修复、真实HTTP竞争门与真实来源MCP成功门。
- 验收/运行/状态文档在独立收尾提交中保存，提交号可由本文件Git历史核对。

没有修改Bot/PokerKit/训练评分/旧profile预算，没有全量宽范围/强度/线程实验。来源清单首批只有1份CFR，候选不等于认证策略；不支持原始缓存EV、任意格式导入或任意树接续。范围文本`+`/区间及持久化撤销历史未实现；报告指标缓存只在当前浏览会话保留，刷新须真实重读。上述是首版覆盖与操作边界，不填假数据。

没有访问/写入默认用户库，没有启停日常5174、推送、部署、参赛或改变外部账户状态。测试服务由runner关闭，功能代码尚未通过重启加载到日常后端。旧H05大库跨1440/390历史浏览器专项未执行，缺原件不冒充通过；本包以真实新建手牌→复盘→研究→原决定返回作为当前兼容主验收，最终结果见上文。
