# 离线复盘中的确定性分析

[分析入口](../../runtime/research/workflows/analysis.ts)把结构化问题和宿主核实的研究上下文转成有来源的事实。只供本机离线复盘。模块本身不注册工具、操作界面或启动求解。启用实验路径与确认面板是否渲染由宿主负责。

## 接入

先由宿主按原有会话权限取得 `view.current`，保留原始数值、评估回执、动作账本和研究身份。将本轮原始问题、完整 `askAgent`、服务端 `ValuePolicy`、授权范围内的 `scopeKey`、只读适配器、取消信号及位置检查函数放入 [WorkflowContext](../../runtime/research/workflows/protocol.ts)。不要让计划提供这些字段。一次比较的示例为

```ts
const analysis = await runAnalysis(
  { intent: "strategy.compare", subjects: ["current", "class", "range"] },
  context,
);
```

- `read` 通过同一会话的权限检查、预算、缓存和限时订阅，成功返回工具的 `data`，失败抛带服务错误码的异常。只读缓存的请求必须在宿主处禁止新求值。取值许可缺失时不得借展示面板补读。
- `isCurrent` 复核授权、修订、档案、物理路径、座位和选择。取消或位置过期时整批作废。每轮至多四次不同补读，分组最多八个对象。动作名沿用真实菜单。下注比例基于当前底池，加注比例为超过跟注的部分除以跟注后底池。
- `source.ref` 为工具数据的回执摘要，不包含事后添加的展示候选。用 `source.op`、该摘要和 `source.path` 对照读口。差值保留首项减后项的顺序。多回执差值的位置中另列第二份摘要。展示候选只能在宿主重新校验后使用。
- `ok` 说明所选口径有证据。`partial` 仅可复述有来源且在覆盖范围内的事实。`unavailable` 和 `stale` 都没有可用读数。质量未知时不能从行动差推断策略失误，也不能把设定的范围称为已证明的均衡。

## 读数口径

| 分析 | 取证与分母 |
| --- | --- |
| 策略比较 | 当前组合与行动席范围的频率可直接取首屏。其他分组一次调用 `range.analyze`。组合权重为己方到达权重乘以相容对手质量。未收录的合法组合单列缺口。 |
| 价值比较 | v1 与分析模块共用存档值及固定策略估值校验。已认证的当前组合直接复用，延迟值经许可从原读口取得。组合 EV、摊牌权益、各行动 EV 分项检查。固定行动 EV 用全部目标权重，实际选取该行动的 EV 还乘相应行动频率。 |
| 行动线 | `range.lineage` 对照逐步路径与账本。自研究根的绝对到达含发牌，行动线概率以已知公共牌为条件。明确指定下注或加注时可用 `action.response` 查看实际下注后按相容质量加权的回应。 |
| 权益分布 | 策略档的 `range.equity` 独立取证，不请求子树 EV。区间份额和加权分位点基于整席已观察到的范围，手牌只作定位。 |
| 发牌比较 | 仅在真实发牌节点按物理牌概率加权。逐牌匹配子节点动作名。缺尺寸的分支不作零频率处理。 |
| 收益构成 | 转牌或河牌取 `combo.contributions` 或 `range.report` 的贡献表。每项已包含概率权重，可直接求和核对节点 EV。 |
| 反事实 | 缺少已认证的对照解时报告 `PAIRED_SOLUTION_REQUIRED`，不推算变化后的收益。 |

## 回归

在仓库根目录使用已安装依赖的 Node 24 运行。定向测试采用合成研究，通过产品服务和注入的回执分别覆盖正常读取、身份错配、缺值与取消。真实存档与桌面界面需要另行验证。

```sh
node --import tsx --test --test-concurrency=1 tests/solver/workflow-analysis.test.ts tests/solver/code-coach.test.ts tests/solver/coach-value-intent.test.ts
```
