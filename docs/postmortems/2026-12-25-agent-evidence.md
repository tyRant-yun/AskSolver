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

[索引](README.md)
