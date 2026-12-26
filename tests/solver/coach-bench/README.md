# W1 教练冻结评测

`coach-public-bench/1` 仅用公开输入、现有 CPU 读者与进程内模型替身。开发集和保留集在修改产品前一起冻结，提交中不含档案、模型内容或用户数据。缺失文件、SHA 不符、旧权限失效或样本不匹配均应失败。

## 重放

在 Windows 的独立源码树，复用 Node 24、已安装的仓库依赖和与 `runtime/go-solver-assets.ts` 匹配的 Compact 目录。使用空的临时目录和新的输出文件。COACH_STUDIES 指向 AS-W1 的父目录，包含 river、turn、flop 各自的 policy.rls 和 full.rls。文件和清单身份固定在 [public-studies.mts](public-studies.mts)。

```powershell
$env:PYTHONDONTWRITEBYTECODE='1'
$env:COACH_RUNTIME='<DesktopV1 payload>'
$env:COACH_STUDIES='<AS-W1 public CPU root>'
node --no-warnings --import tsx tests/solver/coach-bench/replay.mts dev.json development --gate
node --no-warnings --import tsx tests/solver/coach-bench/replay.mts reserved.json held-out --gate
```

首次采基线可去掉 `--gate` 以记录阴性对照。它不改变读数和引用校验。加上时要求所有样本结论及引用通过，外档旧正文不得进入本轮。输出只写一次。每次独立运行都会重新导入核验公开档，清理本次临时解库。接收 NDJSON 的测试端口只监听本机回环。模型传输在内存中注入，每次固定等待 120 ms，不读取本机模型设置或发出任何模型请求。

## 如何判读

- [读数门](oracle.mts) 比较 Core 942c48e 原始公开训练的策略档与同一冻结源单独保存的 Full。核对位置、实体组合、实际菜单、到达、相容质量、策略、按需 EV 与 EQ。身份、策略和质量字段精确相同，数值沿用 W1 的 2e−6 bb 或权益分数绝对误差门。河牌从公开输入 3 × 5 个实体组合枚举 11 对相容组合，独立计算对子 77 的份额和权益。另检验阻断与缺行、不可比档案、只读拒绝。CPU 训练为历史 4 轮，无目标和独立全树质量证明。本次不重新训练、归档或宣称宽树性能。
- [开发集与保留集](examples.mts) 分开题目和席位、路径、花色、街。脚本只从模型实际收到的动作证据选取本地最高 EV，评分端另查 Full 对照。双席问题须校验两份完整类别及份额。负例须拒绝且不产生确认卡或异档成功引用。保留集另查同一手在转牌与河牌的两档下注 EV 顺序反转，禁止把两档相减作为策略变化收益。测试含故意错误的工具选择，invalid 是失败回执数，含重复拒绝与越权探针，不是模型错误率。
- [运行与计分](replay.mts) 分开读策略、额外取值、脚本首段、首个可复核事件或最终回答、总耗时、工具次数、已复用查询、请求 UTF-8 字节和引用摘要。终端事件在本机接收，渲染另用自有窗口实测。无云端用量，实付请求为 0，真实模型质量、价格和 token 未测。真实服务评审另遵循[教练评测](../../../docs/research/coach-model-evaluation.md)。
