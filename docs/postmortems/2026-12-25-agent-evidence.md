# PM-008｜AI 当前节点、缺失证据与失败恢复

- **发现：** 2026-12-24–25，用户观察当前节点不可读和部分回答未能完成；独立任务发现密集矩阵、证据范围、失败恢复需要明确契约。
- **状态：** 多项源码与受控真实 UI 验收已合入；不可泛化为所有设备、实际 paid provider 的回答质量。
- **证据：** [Product PR #146](https://github.com/tyRant-yun/AskSolver/pull/146)、[Product PR #151](https://github.com/tyRant-yun/AskSolver/pull/151)、[独立测试与语义 oracle](../research/agent-harness-independent-gate.md)、[Agent 预算设计](../design/agent-runtime-budget.md)。

## 症状与触发

界面节点已改变而 Agent 仍可能无法读取正确 subject；缺失分组/组合数据时不能从少量样本推断全量。工具预算耗尽或 provider 无可见回答时，用户应看到有证据的回答或明确未完成，而不是无限重试、静默空白或旧节点数据。

## 根因与旧约束失效

当前视图仅是选择，不等于授权或已认证的研究身份。局面变动跨 UI、研究服务、模型上下文；只测模拟工具结果或单轮问答覆盖不了异步 stale revision、缺失值、失配 source、部分成功及下一轮。缺失不等于零；条件行动、联合权重及 EV 分母也不能混用。对每一次外部“未选择节点”的确切根因尚需现场 trace，不能一律归因同一 bug。

## 修复与取舍

Agent 读数引用实际 study/node/actor/path/单位；typed view ACK 要由真实渲染界面确认。恢复保留明确的原问题、经核验事实与缺失性，有限预算内最多一次符合条件的 tools-off 最终综合。对不明网络花费、权限撤销、取消、stale 等不自动重试。此选择牺牲所谓“万能恢复”换取幂等、权限与证据正确性；少一次即时回答优于编值。提供方回执不作为模型正确性的替代。

## 预防、验收与后续

用 [独立 oracle 和受控 provider](../research/agent-harness-independent-gate.md) 检查全量 group 质量、无效身份、原值、缺失值，真实 UI 验证节点切换和后续问答；模型评测需独立真实任务与提供方范围，不能用 mock 声称真实教学质量。下一步可加强跨环境当前视图 trace、组合级证据 API；不记录私人牌局或 API 密钥。

## 追加现场：普通对话的 partial 与前街追溯遗漏（2026-12-25）

已观察同一真实对话的匿名计量：DeepSeek Flash 低推理，4/6 model requests、3/5 tool rounds，7 条工具记录均为 OK，provider stop，约 54s；已用预算未达到相应上限。普通会话保存为 partial，但未持久化具体 missing reason，开发 trace 未开启。精确是哪个分支/判定器设置 partial 尚无法证实；不能把它未经核实归为预算耗尽、提供方能力、工具错误或 UI 问题。原问句、回答、牌面、范围与私有任务标识均不纳入报告。

实际用户意图是询问一条行动线为什么形成现在范围，回答使用了当前范围对前街做推断，但工具轨迹没有 `range.lineage`。当前 `lineagePrefetch` 的字符串触发规则未覆盖实际自然语言中混用 line 的行动线归因问法。源码已有“没有追溯回执时仅说明假设”的指导，实际证据不足时仍给归因说明，因此仅靠语义关键词与提示词不能保证正确覆盖。这说明 trace 的缺失、意图识别与结论的证据约束是三个不同问题；并不能确认缺少 lineage 就是本次 partial 的唯一原因。

- 代码证据：[lineagePrefetch](https://github.com/tyRant-yun/AskSolver/blob/96c39fd0dec48e4cc24e010fb399e6de8892be65/runtime/research/range-lineage.ts)、[Agent 执行与证据保留](https://github.com/tyRant-yun/AskSolver/blob/96c39fd0dec48e4cc24e010fb399e6de8892be65/runtime/research/agent-engine.ts)、[会话服务](https://github.com/tyRant-yun/AskSolver/blob/96c39fd0dec48e4cc24e010fb399e6de8892be65/runtime/research/embedded.ts)。
- **防复发提案（未实施）：** 持久化结构化 partial reason code（例：证据覆盖缺失、预算耗尽、provider 不完整、失败/取消、未知）及安全计数，默认可诊断、不保存原始牌局或模型私有状态；不能确认原因时保留 unknown。将行动线归因按真实语义意图识别，并在回答具体前街动作导致组合消失/变化时要求真实 prior-street lineage coverage；缺档、超预算或未授权则明确缺证，不强制每个普通策略问答额外读历史。选择可观测的最低附加成本，而不是一律增加工具调用。
- **最小复归：** 使用独立合成语义变体（中英文、line、口语）及真实多轮路径，验证该类问题必有 lineage 证据或明确缺证；不要求模型编造前街。单独注入正常 provider stop、真正预算耗尽与无 trace 的 partial，核对理由码及同会话恢复。实际 provider 与产品 UI 仍需受控验收，此案尚未修复。

## 追加现场：第二轮对话的授权范围与 token 放大（2026-12-25）

第二轮实际匿名诊断记录：6 次模型请求累计 100.932s，累计 358,972 input tokens / 21,724 output tokens，达到语义调用预算 12/12；`range.analyze` 两次被拒，`view.current` 一次记录 16.356s。累计 token 不是单次上下文窗口占用或账单金额，单次工具耗时也不等于模型延迟。没有记录用户原问题、牌面、范围、模型原回答或私有路径。第一轮 provider stop 未耗尽的 partial 与第二轮实际耗尽语义预算是两个不同场景，不混为一例。

该结果表明当前问句的研究授权 scope 与上下文证据投影仍需审查：有实际拒绝与高 token 累计，但尚未独立证实两次拒绝分别在哪一个权限/身份检查分支，也未量化各 prompt/history/tool result 的 token 贡献。对 `view.current` 的单次 16.356s 记录须拆分定位、复用、读取与序列化再判断根因。**当前问句授权 scope 与 token 投影尚未修复。** 已存在的 [运行预算合同](../design/agent-runtime-budget.md)、[证据投影](https://github.com/tyRant-yun/AskSolver/blob/96c39fd0dec48e4cc24e010fb399e6de8892be65/runtime/research/evidence-projection.ts) 与 [会话执行](https://github.com/tyRant-yun/AskSolver/blob/96c39fd0dec48e4cc24e010fb399e6de8892be65/runtime/research/embedded.ts) 是接下来分析的起点，不是本问题的已验证修复。

- **预防提案（未实施）：** 以当前用户问题和当前证据节点明确最小必要分析 scope；允许合法已授权分析，不通过广泛放开 scope 绕过拒绝。区分拒绝原因码和用户侧可说明限制；对确定性、多次重复的权限拒绝避免继续发送相同工具请求。按请求记录上下文来源分项 token（初始系统提示、对话投影、工具结果、必要保留证据），重复证据使用身份引用与有界精确投影而非整段重送；保证不遗漏用户要求的 prior-street coverage、必要组合/单位和身份引用，不用删除有效证据换低 token。模型请求、工具等待、服务读取与渲染耗时分别记录。
- **回归验收（未实施）：** 对具有合法当前 scope 与必须拒绝 scope 的两组真实合成研究请求做多轮对照；验证不越权、无重复无效调用、正确证据覆盖及明确部分答案。在同一模型/推理/固定任务条件下分请求比较输入、输出 token、拒绝数、工具/模型 wall 与最终事实正确性；不得声称某一 token 数就是目标上限或现在已有节省比例。

[索引](README.md)
