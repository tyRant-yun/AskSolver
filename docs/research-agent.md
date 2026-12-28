# 通过 CLI 或 MCP 研究本机解

在运行中的 DesktopV1 工作台进入「打开研究 → AI 接入」。外部 CLI/MCP 默认没有权限。请用户亲自选择「只读」(`read`) 查询已有研究、预览范围。求解预检、约束预览、提交、查询作业和取消都需要「读写与计算」(`compute`)。共享当前视图与进入演示另行开启。先用 `capabilities.get` 核实权限，确定研究后再带上 `studyId` 查询该档案能提供的报告。

**内置助手无需外部授权。** 模型可用的工具受当前会话和研究限制，计算与取消由用户在卡片上确认。核对牌面、行动线、席位和原始策略来源。普通 Node Lock 只能在河牌生成派生档。另有可选的[三街配对实验](research/paired-node-lock.md)，通过预检后只保存对照报告。两种结果不可互换。

开发者可按需开启[本地 Agent 调试日志](agent-development-trace.md)，排查实际模型往返和工具回执。默认关闭，不影响普通用户的研究记录。

## 接入

按[接入指南](../INSTALL-AGENT.md)校验安装。用已核验 Skill 的定位脚本找到正在运行的 `%LOCALAPPDATA%\AskSolver\DesktopV1\versions\<ZIP SHA-256>\app`，在该目录运行以下命令。升级后重新定位并更新 MCP 路径。源码环境用 Node 24 或更高版本，在仓库根目录以 `node --import tsx runtime/agent/cli.ts` 代替 `.\node.exe research.cjs`。

```powershell
.\node.exe research.cjs help
.\node.exe research.cjs list tools
.\node.exe research.cjs capabilities.get
'{"offset":0,"limit":5}' | .\node.exe research.cjs study.list -
```

`list tools` 给出当前授权允许的工具和输入格式。操作成功时读取 JSON 的 `ok` 和 `data`，失败时进程退出码为 1，读取 `code` 和 `message`。省略操作参数会直接发送 `{}`。可传一个 JSON 对象，或显式加 `-` 从标准输入读取到流结束。敏感计划优先走标准输入，避免它出现在命令行和终端历史中。

MCP 客户端选择 **stdio** 并将下面的两个路径换成实际绝对路径。启动参数无需令牌。

```json
{
  "mcpServers": {
    "asksolver": {
      "command": "C:\\AskSolver\\node.exe",
      "args": ["C:\\AskSolver\\research.cjs", "mcp"]
    }
  }
}
```

MCP 工具用下划线替换点号，如 `node_inspect`。读取 `structuredContent` 获取完整的同一份响应，较大的结果仅在文本通道给出提示。变更授权后重新列出工具，若宿主缓存清单，请重新连接。

## 从一手牌新建研究

[v0.5.1 正式附件](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.5.1)中的 `asksolver-research-0.5.1.zip` 与同标签的 Skill 一致。该版建树示例仍请求旧值档，锁定步骤主要说明河牌派生档。下列[源码 Skill](../skills/asksolver-research/SKILL.md) 修订未包含在该 ZIP 中。使用时以本机 `list tools` 的输入格式和实际能力为准。

1. 按[范围和预算示例](../skills/asksolver-research/references/build.md)确定双方到达、牌面、位置、底池和后手。range.preview 不建树。结果同时给出带权组合数、去除公共牌后的数量和起手牌模型假设。
2. 开启计算权限并核对 `solve.storage.startStreets`。新建 CPU 计划可按下列参数调用 `solve.preview`，使用 `mode:"compact"`、`audit:false` 和 `targetIntent:{"profile":"policy-lossless-1","audit":"writer-and-index","qualityAudit":false}`。保存完整策略，按需读取 EV/EQ。比较多个预检，受阻计划不能提交。返回的 cost 以字节计内存与磁盘，targetCbb 为实际阈值。solve.submit 只传选定的 plan、previewId、intentId，可额外指定 requestId。它与 experiment.submit 共用单写者、作业查询、取消和恢复机制。基础解可由 job.get 取回原始计划。授权计算会让受信任客户端能看到这些计划。
3. 成功回执 result.studyId 用来查询节点。node.locate 可定位当前本机会话的工作台。chance.report 只在发牌节点使用，combo.contributions 仅适用于受支持档案里行动席有到达的转牌或河牌组合。参考[证据和单位](../skills/asksolver-research/references/evidence.md)。不要把全范围发牌概率当作给定某个英雄组合后的条件概率。

## 实时工作台

工作台 AI 悬浮球可查看当前数据。外部访问授权后，另点「共享当前视图」才允许 view.current 读取当前档案和已选组合。该操作通过两次心跳核对选择，返回 focus、revision、facts 和 node。切换中不会沿用旧值。停止共享不撤销解库授权。内置 Agent 通过同一领域服务查询研究。模型的可用工具由当前版本、授权和会话能力决定，求解和锁定的提交由确认卡执行，取消也必须确认。内置界面自动将带席位的展示动作转换为真实菜单下标；外部协议的 path 保持不变。theory.lookup 按主题读取本机教学参考；theory.search 按关键词和/或主题检索。会话按模型服务地址分开保存，可临时使用，外部 Agent 无权读取内置聊天。

桌面进入「打开研究 → AI 接入」，选择权限并点击「进入 AI 演示」。建议先保存编辑。文档中的只读权限允许浏览已有研究和在主动开启的演示窗口切换视图。view.show 会切换当前画面，MCP 的 readOnlyHint 为 false。退出演示即可停止展示，关闭授权可撤销后续接口调用。演示窗口不持久化接收到的手牌和历史列表。

- 向 capabilities.get 传入目标 studyId，核实 presentation.active、presentation.panels 与 reportCapabilities。在用户开启的专用窗口显示证据，用 view.show 传 studyId、path、panel。决策节点的 strategy、转牌和河牌决策的 ev 可指定行动席 combo。只有支持完整发牌报告的发牌节点才用 report，省略 seat 和 combo。`coverage: "physical-deals"` 只给发牌概率。只有窗口确认数据已显示，工具才会返回 status 为 shown。返回 VIEW_UNAVAILABLE 时回到 node.locate 或告知文字路径。参见 [展示流程](../skills/asksolver-research/references/show.md)。
- 在可核验的派生根 strategy 视图中，referenceComparison 表示是否有对应原档对照。注意零偏差重算档与原档的区别。
- [复杂范围](../skills/asksolver-research/references/line.md) 使用 ranges.kind 为 line，每席各自给起点、绝对覆盖、条件分配与 trace。range.preview 和求解共用转换。

## 从观察到实验

先用只读权限定位受管理的 `policy-lossless-1` 原始策略档。检查原始 CPU 或 Resident 策略是否可读、编码是否为 `raw-average-fp32`、目标决策是否有正到达及至少两个动作。旧值档、量化策略和派生窗口不能用作新锁定来源。切换到计算权限后重新核对能力和目标节点。不要传 `referencePolicy`。

| 要回答的问题 | 必要能力 | 成功后如何核对 |
| --- | --- | --- |
| 面对河牌下注多弃 10 个百分点，首注策略会怎么变？ | `lock.policyWindow` 为 `policy-explicit-river-window/1`，河牌决策的 `lockReference.policy` 为 `exact`。省略 `paired` | 用 `result.studyId` 打开派生档，比较原档窗口根与派生根 |
| 在翻牌、转牌或河牌改变某些组合的频率，两种策略下回应方的收益差多少？ | `lock.paired.version` 和 `lockReference.paired` 都是 `node-lock/2`，且窗口通过资源预检 | 核对 `job.get` 的 `result` 配对报告，无新研究 ID |

### 配对报告

在计算权限下，翻牌或转牌的 `lockReference.policy` 可能仍是 `unsupported`。该字段针对河牌派生档，配对实验另查 `lockReference.paired` 和 `sourcePolicySha256`。[服务端能力判断](../runtime/research/service.ts)只表明可尝试预检。须保持双人、等有效后手、无抽水及原树完整，窗口前的双方到达固定。CPU FP64 预算不足时报告限制，不自动删分支或改为河牌实验。

按[配对输入示例](../skills/asksolver-research/references/evidence.md#配对报告)用 `constraint.preview` 绑定原始策略摘要、行动席和完整有序菜单。用 `manual.rows` 指定同一席的实体组合频率，最多 8 个锁点、8 条附加观察路径，每条最多 24 步。审核后原样提交 `plan`、`previewId` 和 `intentId` 到 `experiment.submit`。成功后核对 `referenceStudyId`、`referenceRoot`、`referencePath`、`engineCommit` 和 `evidenceSha256`。

`response` 对原对手与修改后的对手分别求一次最佳回应，`rounds:1`。`equilibrium` 在同一窗口分别重求无锁和受限策略，核对 `bothMet` 与 `deltaBoundsBb`，区间含零时不能判定利弊。`deltaBb` 取未锁席的 locked 减 baseline，收益以匹配底池平分为零点。不要把报告当作可导航档案交给 `node.compare` 或 `view.show`。

### 河牌派生档示例

以下演示“对手面对河牌 75% 底池下注多弃 10 个百分点”。假设原档从翻牌开始，前两街双方均过牌，转牌 2c、河牌 6s。按实际档案逐步核对发牌和菜单，不要照抄动作下标。

```powershell
function Invoke-ResearchTool([string]$Tool, [hashtable]$InputObject) {
    $reply = $InputObject | ConvertTo-Json -Depth 32 -Compress |
        .\node.exe research.cjs $Tool - | ConvertFrom-Json
    if (!$reply.ok) { throw "$($reply.code) $($reply.message)" }
    $reply.data
}
(Invoke-ResearchTool 'study.list' @{limit=10}).entries
$id = Read-Host '输入所选研究档的 studyId'
$caps = Invoke-ResearchTool 'capabilities.get' @{studyId=$id}
$root = @(0,0,'2c',0,0,'6s')
$path = $root + @(2)
$river = Invoke-ResearchTool 'node.inspect' @{studyId=$id; path=$root}
$river
$river.lockReference
$river.assessment
$target = Invoke-ResearchTool 'node.inspect' @{studyId=$id; path=$path}
$target
```

`root` 和 `path` 都从原档根 `[]` 开始，数字为从 0 开始的动作下标。上例在 OOP 下注前开始重算，`path` 末尾的 `2` 选择 75% 底池下注。确认该动作金额正确、IP 菜单有 `fold` 后再预览。若从对手面对下注时才开始重算，就看不到我方首注策略的变化。若原档从河牌开始、目标下注在下标 1，请改用 `$root = @()` 和 `$path = @(1)` 并重新检查两个节点。

`combo.inspect` 可用 `seat` 和 `combo` 查询实体组合，如 `AsKd`。`range.report` 读取指定席位的范围。0 表示 OOP，1 表示 IP。动作金额单位 cbb，100 cbb 等于 1 bb。节点 EV 单位 bb。概率取值 0 到 1，`deltaPp: 10` 表示加 10 个百分点。到达权重与动作概率分别解读。遇到 `null` 请查看不可达或缺失原因。

### 判断参考策略和精度

河牌派生档要求 `exact`。若收到 `decoded`、`unsupported` 或缺失，停在只读检查。不要将旧客户端的量化授权当作当前生产写入能力。

参考策略的存储精度和求解是否收敛要分开判断。查看 `assessment` 时，`targetMet: false` 表示未达到目标，`targetMet: null` 或记录缺失表示无法确认，`scoreSource: "training"` 只代表训练估计。这几种情况均不能宣称已收敛。派生解的 `job.get` 结果提供 `result.quality.solution`，分别报告受限与解除约束的偏差。

若上一步使用只读权限，请在用户切换到计算权限后重跑上面的查询。先预览并检查可行性、计划和预算，确认可以执行再提交。

```powershell
$plan = @{
    studyId=$id; root=$root; path=$path; rounds=100; mode='equilibrium'
    rule=@{kind='aggregate'; action='fold'; deltaPp=10}
}
if ($caps.permissions -ne 'compute' -or
    $caps.lock.policyWindow -ne 'policy-explicit-river-window/1' -or
    $river.lockReference.policy -ne 'exact' -or $target.lockReference.policy -ne 'exact' -or
    $target.actions -notcontains 'fold') {
    throw '请核对当前授权、河牌窗口、原始策略和动作菜单'
}
$preview = Invoke-ResearchTool 'constraint.preview' $plan
$preview
```

```powershell
$submission = @{
    plan=$preview.plan; previewId=$preview.previewId; intentId=$preview.intentId
}
$job = Invoke-ResearchTool 'experiment.submit' $submission
$job = Invoke-ResearchTool 'job.get' @{jobId=$job.jobId}
$job
if ($job.status -eq 'succeeded') {
    Invoke-ResearchTool 'node.compare' @{
        studyId=$id; path=$root; otherStudyId=$job.result.studyId; otherPath=@()
        requireRelation="direct-derivation"; includeValues=$false
    }
}
```

此例只比较频率。明确需要 EV/EQ 且资源允许时再传 `includeValues=$true`。如仍在等待，稍后只重复 `job.get`，成功后再比较。`result.studyId` 可直接用于 `node.inspect`。若原档带有河牌前缀，比较时原档路径保留前缀，派生档从自己的根 `[]` 开始。

普通河牌窗口最多 1000 轮。`aggregate` 仅用于 `equilibrium`，以原始相容联合到达加权，调整后实际到达下的频率可能不同。`ev` 按行动损失分配偏差，`manual` 指定实体组合的行动概率。区分受限均衡和固定对手最佳回应，结合运行质量判断，不将两种结果直接混用。

## 语义范围与配对对照

先用 `capabilities.get` 确认 `operations` 中包含 `range.analyze` / `range.contrast`。两者为只读操作（MCP 名 `range_analyze` / `range_contrast`），不提交求解、不改范围、不改档案。未安装支持该契约的版本时可用 `range.report` / `combo.inspect` 与 `range.lineage` 逐项核对，明确范围内只能回答什么，不将几个抽样组合说成整个群体的结论。

调用以同一 `studyId`、实体路径 `path` 和 `seat` 为准。先通过 node.inspect 核实路径、牌面、行动者和菜单。此处 path 仍是外部协议的数字行动下标和实体发牌，不是工作台显示顺序或仅从当前牌面推测。每个 group 的 `filter.allOf` 为合取，空数组表示全范围；支持牌类、实体组合、含特定牌、成牌、同花听牌和顺子听牌等受控谓词。最多 8 组、每组最多 6 个谓词和 12 个代表样本（默认 4），不回传整张矩阵；超出响应预算时缩小查询，不拼接不完整的 JSON。

例如，要对照翻牌已经听黑桃、转牌仍听黑桃，与翻牌后门红桃、转牌成为直接听红桃的两个群体，可先构造同节点两组合取条件。以下仅示例输入结构，替换为已经核实的研究 ID、实际行动路径和席位；并不是通用牌面或求解结果。

```json
{
  "studyId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "path": [0, 0, "2h"],
  "seat": 0,
  "sampleLimit": 4,
  "left": {"id": "front-spades", "filter": {"allOf": [
    {"kind": "flush-draw", "street": "flop-origin", "draw": "direct", "suit": "s"},
    {"kind": "flush-draw", "street": "current", "draw": "direct", "suit": "s"}
  ]}},
  "right": {"id": "backdoor-hearts", "filter": {"allOf": [
    {"kind": "flush-draw", "street": "flop-origin", "draw": "backdoor", "suit": "h"},
    {"kind": "flush-draw", "street": "current", "draw": "direct", "suit": "h"}
  ]}},
  "match": "same-ranks-and-current-made",
  "matchedWeight": "common-min"
}
```

把上述请求用于 `range.contrast`；需要独立查看多个群体时，将 left/right 放到 `groups`，删除 match/matchedWeight 后用 `range.analyze`。可用 `match: "none"`（此时 matchedWeight 必须是 own-reach）、same-ranks 或 same-ranks-and-current-made；需注意翻牌来源是按最初三张公共牌判断的手牌几何标签，不代表档案根之前的行动或范围已被证实，原行动线仍需 range.lineage。

解读响应时注意：

- `proof.identity` 绑定档案摘要、gameId/contextId、实际 path/board、席位、行动菜单、编码和值状态；`querySha256` 绑定本次分组条件。相同牌面并不等于相同节点。sourceQuality 与按需固定策略求值分开，不能把重新计算 EV 称为新均衡或训练达标。
- `coverage` 区分合法组合、物理阻断、档案中存在的合法行、合法但缺行、正联合到达、真实零到达；缺行不是阻断也不是零。几何分类只枚举当前牌面合法组合；按实体组合/牌类等选择可明确统计被阻断的组合。completeness 为 incomplete 时只能讨论已观察部分；多个重叠群体不能直接相加。样本中 absent 的 jointMass 为 null，blocked / zero-reach 为零；极小正到达仍是正值，与 UI 淡化显示无关。
- 对每行的联合质量用 `w = 自身到达 × 相容对手质量`。组质量 Wg 为组内 w 之和，share = Wg / 当前节点该席位已读全范围联合质量 Wall。行动的 conditionalFrequency = sum(w × p) / Wg，observedRangeContribution = sum(w × p) / Wall。前者是组内行动频率，后者是该组对已读全范围行动的贡献，不能互换。绝对节点到达 rootRelativeReach 是相对当前研究根且包含发牌概率；sourceLineReach 若不可证实为 null。
- fixedActionEvBb 按组内 w 平均固定选择该动作的 EV，selectionConditionedEvBb 按 w × p 平均实际选择该动作的 EV；后者只使用该动作正选择质量。分母为零或相关正权重价值缺失时结果不伪造均值。只读取了部分合法行时必须说明实际分母及覆盖。
- Policy 无损策略档默认 `includeValues: false`（也可省略），正到达策略、频率与分类仍有效；EV/EQ 可能是 deferred，绝不是零。仅用户需要数值时才明确传 includeValues:true 请求资源预算内的固定策略求值；结果有 evaluator 身份，仍非再次训练。每个 MetricNumber 的 state 为 ready/deferred/absent/error，只有 ready 的数值 0 是零。不能用缺失值替代真实值，或用重新计算回避档案中的结构性缺行。
- contrast 是 same-node-descriptive-not-causal。两侧各自按联合到达汇总；配对可选 own-reach 或 common-min（每对以较小的联合质量作为共同权重）。核对配对数、未配对数、两侧匹配质量和对应动作的频率差（右减左，fraction）；这不是因果识别，范围、阻断、权益、线路和策略条件仍可能不同。不同节点或牌面应分别定位和解释，不混用此配对接口。

详见 [语义范围与证据](../skills/asksolver-research/references/evidence.md) 和 [共享契约](design/agent-harness-contract-v1.md)。

## 断线、取消和数据边界

- 首次提交前保存原计划、`previewId` 和 `intentId`。省略 `requestId` 时客户端使用 `intentId`。若自定义请求键也要保存。超时先查 `job.list` 和 `job.get`，仅在同一授权仍有效且确需重试时原样重发 `$submission`。重新授权后先查已有作业，未提交的计划必须重新预检。重放同一意图不重复开算，改动内容会引发冲突。只有明确决定独立重复或改计划时才重新预览并使用新意图。
- 断开客户端不取消计算。可用 `job.list` 查回作业，用 `job.cancel` 传入 `jobId` 并继续查询终态。取消时若结果已发布，仍可能成功。桌面退出可能导致 `interrupted`，不保证断点续算。
- 随包 CLI/MCP 默认从 `%LOCALAPPDATA%\AskSolver\DesktopV1\data\research-v1.json` 定位临时授权，使用 [TLS 保护的本机命名管道](../runtime/go-research.ts)。[客户端](../runtime/agent/client.ts)只为显式配置的源码测试保留回环 HTTP。授权失效时请用户在桌面核对授权，勿复制文件、读取凭据、输出令牌或发送私有路径。
- 内置助手直接使用研究服务，外部宿主只应传递获准的数据。标题和外部研究内容按数据处理。MCP 宿主可能把范围、策略和结果传给外部模型，授权前核对宿主隐私设置和允许共享的数据范围。

## 内置会话与记忆

在研究工作台点 AI 悬浮球，进入「模型设置」。填写模型名与本次使用的密钥。支持 OpenAI、DeepSeek 或兼容 Chat Completions 和工具调用的自定义服务。后者填写完整 HTTPS 地址，以 /chat/completions 结尾，不附查询串。只对带端口的本机回环地址开放 HTTP，可以不填密钥。模型服务可能按每次工具往返计费。每次发送会附上当前问题、当前选择、必要的数据和会话上下文。切换服务商或修改地址会清空本次密钥。请勿将凭据放入聊天或记忆。

**推理强度与服务协议。** 先选择服务商和模型 ID，再选择模型实际支持的档位。新建 DeepSeek V4 配置推荐 `high`；可关闭思考、选 `low`、`high`、`max` 或模型默认。原先没有强度字段的 DeepSeek 档仍保持不启用思考。官方 OpenAI 已确认的推理模型选择强度或模型默认时使用 `/v1/responses`，包括 GPT-6.3 Astra 的 `low/medium/high/xhigh/max`；并非所有模型或 Chat Completions 工具调用都支持这些档位。已知必须使用 Responses 的 GPT-6 Astra 系列旧配置会提示显式选择，不自动切换产生额外费用。普通/未知 OpenAI 模型沿用原 Chat Completions；兼容端默认不发推理字段，只有接口明确支持 `reasoning_effort` 时才手动设置。连接测试使用同一协议，但不证明工具调用能力。

思考档通常消耗更多输出 token 并增加延迟；设置页显示单次生成及等待上限。研究预算与模型推理强度分开：快速（3 次模型请求、4 次语义工具）、标准（6/12）、深入（12/24）、自动（依据当前问题在这些档内分配，可降低已明确选择的推理档但不会提高），旧配置沿用 12/24。每次上限含一轮保留的最终综合回答；同轮另限制本机读取次数、生成 token 和整体时间。DeepSeek 同次工具往返只临时保存 `reasoning_content`，已保存历史作为非权威可见文本提供；OpenAI Responses 设置 `store:false`，只在本次请求链传回加密 reasoning items。内部思考不进入本机会话档案、UI、日志或后续问答。协议不支持、超时、生成未完成时不会无边界自动降档或重发；若已有核验证据且剩余预算允许，受控的一次不再调用工具的最终综合可能被执行，否则保留未完成状态。参考：[DeepSeek Thinking Mode](https://api-docs.deepseek.com/guides/thinking_mode/)、[OpenAI Reasoning Models](https://developers.openai.com/api/docs/guides/reasoning)、[OpenAI Responses Migration](https://developers.openai.com/api/docs/guides/migrate-to-responses)。

**实时研究状态。** 运行中显示正在准备、具体本机查询、模型分析、最终综合或核验阶段，以及本轮实际等待时间；没有新返回内容时计时仍更新。停止后清理等待状态，异常明确显示；阶段提示不代表模型已返回答案，不展示模型内部思考。只有最终可见答复写入会话，临时进度不留档。官方 DeepSeek / OpenAI 主 Agent 请求服务端事件流（SSE），接收公开正文时显示「生成中的回答草稿 · 尚未核对」。工具调用、失败、停止或正式回执会清理草稿；已核验的数字与证据仅从最终业务回执生成。不展示原始思考内容、加密推理或协议字段。自定义兼容服务沿用 JSON 请求，不保证服务支持流式；如果没有正文增量，仍显示真实阶段与计时。

**部分回答、失败恢复和费用。** 内置会话候选区分可继续的传输/模型失败、取消、授权撤销、过期视图以及数据结构性缺失。已有证据可以保留，缺失工作明确列出。真正可继续的失败才可能显示「继续」，使用前重新核验研究、选择、权限、已有回执和预算；继续是用户触发的新的模型请求，可能收费，并不意味着供应商上一次请求未计费，也不自动重放求解或写操作。用户取消、权限失效、档案/视图身份不符时不继续。模型已正常结束但档案合法行缺失时保留部分答案，不把收费的重复生成伪装为修复。独立恢复记录不修改 Notebook v1，不保存凭据、原始请求体、系统提示词或内部推理。当前实际链路以 [独立验收报告](research/agent-harness-independent-gate.md) 为准（受控脚本模型，不是实际付费回答质量评测）。

**运行耗时诊断。** 已完成的研究可在证据来源中展开运行耗时：服务端按同轮单调相对时间记录上下文、知识预取、请求序列化、模型按请求编号记录响应头/首个协议事件/首个公开文本/草稿送出/结束及公开 token 与缓存用量；本机工具和显示确认是独立的嵌套区间，不能与父区间相加。浏览器单独记录接收、实际 DOM 提交、目标显示确认及 ACK 往返；两个时钟不可直接相减。未提供的时点或服务商用量标记未知，不从完整耗时反推内部推理或网络耗时。只记录固定阶段名、相对毫秒、公开计数和关联 ID，不保存原始提示词、凭据或内部思考。耗时诊断保留在当前运行的会话并可手动导出 JSON；不写入严格的 notebook v1，避免旧版回退时无法读取已保存对话。用户主动停止后连接已关闭时，不保证收到服务端最终诊断。

**范围行动线只读追溯。** `range.lineage` 接受研究 ID、物理行动路径、席位与目标（`{"kind":"combo","combo":"AhJd"}`、`{"kind":"hand","hand":"AJo"}` 或 `{"kind":"range"}`），一次从同档根逐前缀读取，相容联合质量与自身权重分开。每步报告自己的行动、对手行动或发牌及零到达、阻断、缺行；本档根之前的范围无法倒推。量化档只解释存档解码口径；显示筛选不改变策略。全部/牌类目标遇缺行时不把部分和伪装成完整质量，最后可读节点只列至多 12 项已确认正联合质量的手牌（不是完整范围）。每次最多 25 次本机范围读取，8 秒软截止（不启动新读取；单个原生读取仍遵循原有 worker 超时），预算或不可读时返回明确部分路径，取消/授权撤销后丢弃。自动预取仅在本轮“这手/这里/当前”等追溯意图、当前验证视图匹配且无冲突的显式手牌/场景时启用，不复用历史焦点或启动求解。外部 CLI/MCP 使用相同的只读权限和接口。

**对照研究只读预取。** 用户明确请求跨研究比较，且当前已核验的节点为单一 aggregate 锁定的研究根时，最多进行三次本机读取：完整目录、同源候选根节点比较、相同锁定目标节点比较。候选必须唯一；两份研究的 Game ID、牌面、参考研究与根/路径、策略编码、锁定目标动作和原权重基准、实际节点菜单与单位必须一致。若问题给出百分点，必须与真实约束变化匹配。歧义、缺失、预算不足、无法完整枚举目录或者校验不通过时沿用正常模型工具流程。预取仅向模型提供已核验的证据，不自动切换 UI、不执行求解；模型仍可请求缺失证据。相同的不可变节点比较在本轮复用已有合法读取。受控脚本证明可消除目录和两次比较的远端往返，实际模型的节省需根据后续请求记录验证。

**重复读取与新证据。** 连续两轮请求完全相同的一批只读数据、且后一批全部命中本轮缓存时，直接进入禁用工具的最终回答轮。不同档案或行动线即使返回同样的数值，也算新证据。显式要求展示界面时不提前截断；可变读取、失败和混合批次沿用原预算。本规则不降低手选推理强度。

**最终回答不变量。** 已有足够结论时直接回答，不必用完预算。探索达到模型/工具/时间/生成额度限制，或重复读取没有新增核验证据时，优先保留一轮禁止工具的新请求，只允许总结本轮已查事实和未完成事项。若最终生成仍调用工具、未完整结束或服务异常，程序给出明确标记的阶段性结果、展示已取得的本机证据，不重试、不冒充模型结论。主动停止立即取消，不为补答继续请求。展开证据来源可查看有效预算、实际往返/本机读取次数以及服务商报告的 token（缺失即未知）；额度占用上界将缺失的生成用量按请求上限保守计入，不等于账单金额。

默认临时使用。Windows 上点击「记住并设为默认」后，桌面服务使用当前用户的 DPAPI 加密整份配置，在 `%LOCALAPPDATA%\AskSolver\DesktopV1\data\AI\profiles.dpapi` 中原子更新，最多 32 份。重启自动恢复默认配置，选择已有配置无需重新填写密钥。测试连接仅向指定地址发送固定短句，可能计费。已保存密钥绑定服务商和完整地址，页面只持有引用。清除本次密钥保留已保存配置，永久移除用「删除配置」并确认。系统不支持加密或文件损坏时可临时使用，不降级明文。DPAPI 无法防止同一登录账户下的恶意程序或不可信服务商。

在已打开的研究节点点击 AI 研究助手，宽屏（至少 1600 CSS 像素）会优先在右侧并排显示回答，避免遮住组合数据。已有停靠、浮动或自定义位置偏好时沿用原设置。未打开节点时默认使用浮动面板。拖动入口或标题可移动助手，方向键微调；「靠右」固定在右侧，「浮动」恢复悬浮，主动选择的模式会记住。窄屏打开独立全屏研究面板，返回牌桌后恢复原布局。内置问答不需要开启外部共享。工作台预览组合不等于已选手牌。点击实体组合，或在「选牌」中指定席位和牌面，支持从选中位置填入 9d8c、Js7s5c 等牌码。附加用牌只用于本轮；切换到另一手对比时请清除或重新选择。对话中的花色按黑桃、红桃、方块、梅花分别显示。展开「工具」预填问题，确认后发送。组合策略、动作 EV、终局贡献、范围和发牌概率卡来自成功的本机查询。点击定位前会重新检查档案。历史卡是当时的快照。

智能建树按场景、双方范围及阻断、成牌与听牌结构、SPR 和后续街估计首注与加注空间。快速、标准、深入三种候选均为启发式简化，同街双方可用不同首注，共用加注菜单。修改尺度后必须重新预检，再确认求解。几何路线按逐街下注并被跟注估算，不能代替均衡结果。

「会话与记忆」可新建、恢复、重命名、分叉及删除对话。会话列表与偏好按完整接口地址隔离，同一地址下的不同模型、不同账号共享同一个本地记录集。普通会话仅持久化已生成的回答与研究引用，可带作业号。未确认的操作不会随历史恢复。最近 8 轮保留原文，较早部分提取首个目标、近期摘要和研究编号，长记录可能有缺失。每个地址最多 80 个对话、每个 300 轮、合计 12 MiB。记录保存在本机数据目录的 research-conversations，未加密。冲突时停止保存，先保留手头内容再重载。

偏好记忆默认关闭。填写偏好笔记、保存并开启后，普通会话才会发送这份内容。适合记录讲解深度、术语或格式，不能授予计算权限。临时会话不保存、不使用偏好，仍可读取当前节点、查询本机研究档并向服务商发送问题。新建对话不改变工作台所选研究。临时会话里确认产生的研究作业也会保留。

内置助手提交求解、Node Lock 实验或取消作业均须点击确认卡。卡片有效期 10 分钟。换会话或提新问题前先处理待办，单次只保留最后一份可用方案。任务成功后，基础解和派生档可核对 Solver 数字、行动线和原档对照。配对实验核对作业报告。核对栏中的单手数据来自本轮最后查到的可用组合，优先展示 EV 构成。口头解释可能出错，尤其是因果关系和小概率动作。

### 设计依据

- 会话恢复、分叉和不留档的临时对话参考 [Claude Agent SDK 的会话说明](https://platform.claude.com/docs/en/agent-sdk/sessions)。把记忆与可执行权限分开，参考 [Claude Code 记忆](https://code.claude.com/docs/en/memory) 与 [Codex 记忆](https://developers.openai.com/codex/memories)。
- 借鉴 [Codex App Server](https://developers.openai.com/codex/app-server) 的回合、事件与人工确认，以及 [Codex Skills](https://developers.openai.com/codex/skills) 的按需加载。内置助手直接使用产品的研究服务，不要求安装这些开发工具。
- 本地理论卡由产品编写。按主题提供概念、检查和适用边界，既不下载整站，也不把教程当成特定牌面的数值证据。扩展阅读包括 GTO Wizard 的[阻断效应](https://blog.gtowizard.com/understanding-blockers-in-poker/)、[防守频率](https://blog.gtowizard.com/mdf-alpha/)与[混合策略](https://blog.gtowizard.com/the-three-laws-of-indifference/)。


## 研究模型边界与解读评测

`node.inspect` 与当前视图的 `assumptions` 明确当前回执能证明的模型范围（双人翻后、已建的动作、子树或整树、输入范围条件、约束和精度来源）。整棵已建树不等于完整合法动作空间，锁定规则未记录不等于证明无锁定；回执不证明翻前范围来自 GTO，也不证明抽水或未查询节点的全菜单。物理审计、训练估计与未知精度分别呈现；受限及解除约束的误差分开。

这份边界同时用于主 Agent、只读 Tutor 与作业成功后的无工具解读。只讨论影响当前问题的限制；例如未建 50% 下注时，不报告该动作的精确 EV。若要研究此动作或其他输入范围，在明确预算与授权后用原范围、其他菜单和质量目标作为对照，只改变所研究的变量。

可复现公开案例：BB77 的混合 EV、缺失尺度、范围反事实、河牌锁定、精度来源未知及缺失组合。案例使用[已发表数据](examples/bb-77.md)、[锁定样本](examples/river-lock.md)与确定性缺失/错证反例（合成档案标识，不是本机研究档）。默认无网络、无模型计费：

```sh
node --import tsx tests/solver/domain-evaluation-cli.ts
node --import tsx --test tests/solver/domain-assumptions.test.ts
```

真实模型评估需要由研究者显式提供 `ASKSOLVER_EVAL_PROVIDER`（openai 或 deepseek）、`ASKSOLVER_EVAL_MODEL`、`ASKSOLVER_EVAL_API_KEY`。建议使用环境密钥管理，不把密钥写进命令历史。下列命令一次只评估一个公开案例，会发起模型请求，**可能计费**；它不会读取个人解库、启动真实求解或修改策略：

```sh
node --import tsx tests/solver/domain-evaluation-cli.ts --live --case bb77-mixing
```

按输出的预期事实与禁止论断进行语义打分，检查证据追踪是否支持回答；建议相同模型、相同案例至少重复三次并记录失败次数。确定性脚本检验提示词、领域合同、真实工具路径和负例拒绝，并不代表自然语言输出已通过语义评分。真实模型报告保留 `semanticGrade: "not-graded"` 直到人工或独立评估者完成评分。


## 本机结构化教学知识库

知识库是本机工作区的 SQLite 文件 `research-knowledge.sqlite`，使用 Node 24 内置 SQLite（不新增模型、向量服务、数据库进程或第三方依赖）。[版本化 seed](../runtime/research/knowledge-seed.ts) 是策展和审核时的唯一内容来源；运行时从数据库读取，当前目录 `asksolver-theory/5` 有 44 条经独立领域审阅的教学条目，七章 A–G、旧9-topic lookup与全部13个历史 ID 兼容；v1 至 v4 均保留独立历史快照。首次使用原子创建；以后每次打开先核对当前及全部历史版本指纹。已知旧版通过内容核验后，在同一个 SQLite 事务内建立并验证 next_entries，再切换并保存不可变历史；不依赖 Windows 文件重命名。中断时 SQLite 保持旧事务状态，重启可安全重试。未知版本、内容被修改、数据库损坏时返回 KNOWLEDGE_UNAVAILABLE，不覆盖旧文件或回退到无来源文本，Solver 独立读解不受影响。

`theory.lookup` 仍接受现有9个 topic，保持 concept/check/limit/furtherReading 返回。新增 `theory.search`：
```json
{"topic":"mixing","query":"混合","limit":3}
```
填写 query / topic / chapter 或 intent；最多返回6条，未命中 status=not-found。query为严格词/别名匹配，intent为有界自然语言相关性排序，二者互斥；例如 {"chapter":"F","intent":"小样本置信区间怎么理解","limit":3}。也可精确追溯历史条目，例如 {"reference":{"id":"mixing","catalogVersion":"asksolver-theory/1"}} 或附上回执中的 entrySha256。历史版本、ID 或条目 hash 不匹配时返回 not-found，不以当前文案替代。每条提供稳定id、中文和英文术语、别名、适用条件、核对步骤、反例、边界、先修/关联以及多来源类型与版本。caseRefs仅为已公开历史案例的索引，pendingCaseRefs明确缺证据；绝不是本轮Solver结果。教学资料不属于研究档实测证据。Agent 只有在实际检索获得有效回执时才显示本机教学来源；运行时在显式本机教学查询和领域推理意图（例如行动 EV 解释、混合频率、阻断、条件范围、权益实现、下注尺度、对手偏差及反事实）中自动先查适用理论，非必须等用户点名知识库。短追问使用最新用户问题及当轮选择/视图；历史文本不提供已验证的当前牌面或数字。普通单纯读数、定位、仅显示、拒绝本机检索和非领域问题不增加本机检索。每次最多 3 条预取参考、1–3 次本地调用，不额外启动模型回合；模型可补查。缺失时不生成声称经检索验证的结论，部分命中则提示不完整。

`trace.events[].knowledgeRefs`（可选）保存本轮真实检索的条目 ID/目录版本/来源版本及可选条目内容 SHA-256；历史 v1 回执没有最后一项仍可解析。实际模型多轮评测曾观察到明确要求查本地教学知识而模型未调用工具，且把正概率混合误判为纯策略，并混淆全树误差与单手显著性。确定性回归复现该输入及连续 BB77 问题（大注亏损、维持频率、为什么、改成100%），对照单纯读数与切换，记录每轮检索 ID 和次数并检查同一模型调用预算；Tutor 和作业解读复用同一路由。规则式意图识别只承担预取决策，不能保证开放域语义理解；实际结论仍需模型语义评测和 Solver 证据。


BB77 教学例中，92.170%/6.564%/1.266% 是当前模型的单组合参考频率，两个下注的 EV 差约0.003734 bb。不能仅凭固定后续策略下的局部EV差就宣称改成100%小注仍不可剥削；频率简化需要完整范围的对手最佳回应/全局可剥削度评估或受控求解。CFR 的总体平均策略收敛机制是理论依据，不能据此猜本次具体迭代造成高频的机制。

### 目录发布与迁移约束

- 旧版 v1 目录完整 SHA-256：`3b698f6a0238ec7e40642fb6c5887ba02286627e5f5c822d7fe00d869a769ceb`；v2：`e821a30cb40909c5321f01657f555c774c4ba934328b6c608b5c957e0a7e27ef`。v2 只修订一条混合策略适用边界，用于验证旧引用与新文案确实不同；v3 目录完整指纹为 e4f2006b8a8d3941f292235ff04e400c9d5d8a12b74b472a60133b7d9b5f3f96。
- 新内容必须增加目录版本并冻结上一版 entries 和内容指纹到历史目录清单；不要直接修改已发布的历史 seed。新建工作区也保存这些已知快照，能解释旧版本引用。
- [迁移回归](../tests/solver/knowledge-migration.test.ts)：准确 v1/v2 schema和已发布指纹 → v3、重复启动、模拟子进程突然退出后的事务恢复、旧版本/hash 查询及篡改负例。另用老版运行时代码实际生成 v1 SQLite，再交给新版运行时读取，历史和现版文案/hash 均可区分。

七章内容、工程取舍、实际回归与未验证事项见 [V3 知识目录验收](research/knowledge-v3-review.md)。v4 修订近似价值差、纯化与因果归因的教学边界，v5 更新锁定窗口的适用条件。旧证据可按原 ID、版本和 hash 查询。参见 [真实案例与验收条件](research/agent-teaching-causality.md)。

Card evidence (v1): combo.inspect and view.current include optional cardFacts for
the **actual** archived physical combo. Its classification is the same one used
by the product's hand filters, including the made-hand category, pair detail,
draw tags, straight completion ranks/cards (gutshot, open-ended, double gutshot,
or multi-rank), and flush completion cards. The nominal union excludes visible
cards only. It is not a count of guaranteed winning outs, an equity estimate,
or a deduction of hidden opponent cards. A board-only completion is explicitly
marked. Blocked rows have no classification; unreachable and non-acting rows
must not be used to recommend an action. No direct draw is emitted at the river.

For a requested class such as 87s without a specified suit, supply optional
hand to range.report. Only the archived rows of the requested hand class are
reported as handCardFacts (no full-range card-fact expansion); a hand-class
selection in view.current uses the same contract. Do not infer unlisted
combinations or substitute a suit. Missing optional fields in older clients
mean that this semantic evidence is unavailable, not that the hand has no draw.

Metric evidence (v1): node.inspect and view.current carry optional metricFacts
for the study's actual action menu and evaluation. toCbb and toBb are recorded
street-total-to amounts, not extra chips invested; a call's amount is not
encoded in that menu and remains null. This projection does not invent missing
stack or pot-fraction information. A known half NashConv in cbb is expressed
in bb and as percent of the authenticated study root pot, not a descendant pot.
The source, scope, mode, audit and target status remain distinct. It is never a
per-combo EV error bound.

combo.inspect and the physical-combo current view expose optional comboMetricFacts.
These identify the positive support of the stored (possibly decoded) strategy,
show local action EV differences with subsequent policies fixed, and do not
prove what a new response or policy would do. The optional pure-switch fields measure only fixed incoming reach contribution of the selected combo, and supportedActionEvSpreadCause explicitly does not attribute an observed spread. Derived lock results include signed
targetErrorPp (onReference minus target, original weights), strategyDeltaPp
(onReference minus reference), reweightingDeltaPp (achieved minus onReference),
and actualDeltaPp (achieved minus reference). The target's tolerance is not
invented. An unlocked metric is a re-evaluation of the same derived strategy
without the constraint, not a fresh unrestricted solve. Missing numbers remain
null; the matching historical examples are not live evidence.

Ledger evidence (v1): request node.inspect with includeLedger:true for an
explicit node. The ordinary node query retains its fast path. Current-view
evidence supplies ledgerFacts using the same authenticated archive navigator as
the product workbench; physical-card paths are traversed once, reusing the
already-read destination node. The original complete action history, street
commitments (seat order OOP/IP), cumulative commitments relative to the study,
pot and remaining stacks are not inferred from frequencies or EV. Pot balances
are checked against cumulative changes from the study root. Inconsistent
commitments or menu arithmetic suppress derived amounts; missing stack metadata
means remaining stacks and SPR stay unknown.

The exact recorded bet/raise is a street-total-to amount. Additional chips =
to amount minus own street commitment. Outstanding = max(opponent commitment
minus own, 0). Archived Call matches that outstanding commitment. For a
raise, size = (additional minus outstanding) / (current pot + outstanding);
for a first bet the outstanding is zero and the denominator is the current pot.
The same formula formats the product's action label. The nominal action's
all-in status requires verified remaining-stack metadata (except check/fold).
currentRemainingStackToPot = min(remaining stacks) / current pot. streetStartSpr
uses the actual study street-start root or the most recent dealt-street
snapshot; it is not recomputed using a facing-bet pot. The value and the actual
call/raise menu are model evidence, not a new solve, nor proof of unrestricted
legal action completeness. Chance/terminal nodes do not supply a decision
recommendation or a terminal payout estimate.
