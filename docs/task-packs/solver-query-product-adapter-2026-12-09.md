# 常驻查询产品适配增量

接纳目标来自[收尾包](solver-enablement-closeout-2026-12-09.md)。本文只记录产品适配代码及本次执行证据；源性能证据不等于产品旅程成绩。

| 用户行为 | 适配入口 | 当前边界 |
| --- | --- | --- |
| 已有4–9解的矩阵、组合详情、双方范围分页 | `TurnPageCache`→`queryCompleteNode`→`completeNodePage` | 新通道仅在组件锁已接纳`query-session.rs`快照后启用；接纳前明确走原分页入口。原分页业务合同不变，同解同路径双方复用完整快照，保留浮点到达权重与非行动方null策略 |
| 同解后续牌聚合 | `queryNativeReportChunk` | 每块1–4张，原生同实例计算；这只是运行适配，持久报告作业和UI接入须另验 |
| 取消/查询超时/关闭运行时 | `QuerySessionTransport`、`closeResidentQueries` | 终止隔离进程，等待实际退出，失效世代响应不得发布 |
| 旧1–3查询 | 原查询入口 | 保留原型号与来源，不静默换源 |
| 实验锁定解、EV构成 | 待独立业务合同 | 不把实验文件声明为旧8/9，不以本适配记录声称产品已支持 |

主旅程验收固定为打开既有完整解→矩阵及行动EV→双方范围/曲线→相邻节点→返回→同解报告→保存重开。报告可用小真实输入闭环，大范围报告性能仍须分开说明。

主要代码：`runtime/engines/query-session.ts`负责原生传输、完整节点验证、全局单常驻实例与两个节点缓存；`runtime/analysis/complete-node-page.ts`负责既有分页投影；`runtime/engines/turn-page-access.ts`保留分页接口；`runtime/analysis/real-service.ts`关闭时释放常驻实例。原生binary由固定组件构建于产品`engines/postflop/target/release`，生产代码不访问源仓路径。

全局至多一个驻留解，声明内存按既有型号上限（256MiB、2GiB、4GiB）加32MiB响应余量；60秒空闲驱逐。声明预算不是OS工作集硬限。求解开始前必须等待`closeResidentQueries()`（启动集成尚待接纳）；搜索占用时新查询返回资源不足。旧同步导入/恢复身份验证同样不能与大驻留解叠加加载。

本增量已执行：`npx tsc --noEmit`通过；`node --import tsx --test tests/solver/query-session.test.ts`3/3通过，覆盖超时/取消后失效及进程退出、游标并发拒绝、64KiB请求上限、浮点兼容权重分母、行动主序列及非行动方null。测试采用确定性传输替身验证生命周期，没有把替身当成数值或产品旅程证据。

真实原生/产品主旅程：待固定组件binary构建后执行；此处不写为当前通过。完整源25.13倍和约11毫秒暖查询证据按源说明复用，不由本轮重新测试或宣布整体百倍。
