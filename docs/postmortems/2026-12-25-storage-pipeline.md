# PM-006｜RLP 中转、重复校验与值档案的身份边界

- **发现：** 2026-12-24–25，GPU Full 保存/校验及 Standard/Compact 大树路径问题。
- **状态：** Core PR #52 + Product PR #151 已合入受能力认证的 direct storage 路径；控制夹具通过的范围、正式实机与宽树性能分别记录。
- **证据：** [Core PR #52](https://github.com/tyRant-yun/AskSolver-Core/pull/52)、[Product PR #151](https://github.com/tyRant-yun/AskSolver/pull/151)、[存档决策](../design/solver-storage-decision-2026-12-25.md)、[六路径验收](../design/storage-six-path-acceptance.md)、[能力台账](../capability-delivery-ledger.md)。

## 症状与触发

GPU reduced 路径先写完整物理 FP32 RLP 再转换目标档案，可能产生大中间文件、后续 CPU 回放和等待；旧 Full 的完成/校验界面不能证明已经生成并验证成品。另一个确证的源仓失败是在 CPU valued archive 中，回执含物理策略哈希而不可变 manifest 缺少该绑定，候选被正确拒绝。

## 根因与旧约束失效

RLP 原本用于独立验证、互操作和保留原始策略，并非所有用户保存的最优中间格式。后来适配新增功能时继承旧串行转换，局部“支持精简”不代表真正绕开 RLP。原写入回执若不与实际文件 manifest/消费策略绑定，也不能防止报告与实际档案不一致。

## 修复与取舍

Core 采用显式策略冻结、目标 profile、真实 root readback、原子发布与源策略绑定，[d3d7830](https://github.com/tyRant-yun/AskSolver-Core/commit/d3d7830221c168f8500e548cf7599d80393da78f) 封存 CPU consumed source。Product 仅对已认证 producer 默认直达 Full/Standard/Compact；显式 legacy/RLP 保留且不静默降级。区分 writer-index 与独立全字节 readback；默认不重复独立全树 FP64/BR，显式校验、外部导入、不确定恢复仍独立校验。策略优先档有潜在收益但 EV/EQ 查询可延迟，不等于同值档案。不可随意丢弃原始 RLP 的恢复/Node Lock 能力。

## 预防、验收与后续

六路径 gate 固定每个后端同一来源，绑定 source triple、目标档案、真读回、错来源、损坏、恢复和取消; 区分完整策略 codec 检查与 sampled 独立数学 oracle。控制夹具的六种档案可说明已覆盖来源和数值边界，不等于实际宽树 GPU native producer、故障恢复全程和新正式性能已通过。场景变化先读 [PM-005](2026-12-25-cpu-valued-save.md) 与存档 ADR，不得用第二次重复高精度校验替代真实身份契约。

[索引](README.md)
