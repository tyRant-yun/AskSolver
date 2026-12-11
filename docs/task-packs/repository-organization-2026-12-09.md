# 研究与练习的共享策略读取

## 实际能力与缺口

| 已知限制 | 工程决策 | 验证方法 |
| --- | --- | --- |
| Bot 现有策略表/蓝图读取分散，尚无完整统一策略库 | 明确策略数据、通用读取、Bot 运行与强度评估的独立职责 | 不把目录规划写成已实现能力 |
| 研究直接依赖 play 策略类型/范围传播，并硬编码 Bot 实验目录 | 提取共享策略领域代码；增加产品安装目录登记入口；旧导出保持兼容 | 真实小蓝图浏览与两条范围交接、原有范围/策略检查 |

主要旅程：登记的 HU100 候选策略包 → 翻前浏览 → 两条公开动作路径 → 翻牌范围与账本交接。无 Bot 启动、无新增求解。登记只定位数据，不变更候选质量、原生格式或既有业务合同；旧安装路径显式登记以保持兼容。

## 接入方式

产品新增 `src/domain/strategy/{pack,preflop-ranges}.ts`，移动原有包验证和范围传播实现，数值/规则不变；旧play导出保留兼容。翻前研究来源直接使用共享领域层，安装位置改由 `runtime/strategy-library/installed-catalog.ts` 和 `config/strategy-library.json` 解析，测试也通过同一登记读取来源。旧数据目录显式登记，不搬迁/复制数据，不改变候选质量或旧解身份。环境覆盖、相对路径基准、换机器数据恢复与重启要求见[running](../running.md)。现版仍只适配既有HU100候选，集中策略库、更多格式/来源与原生策略发行未宣称完成。旧业务服务中部分练习/报告类型兼容依赖留待新产品重建阶段，不在本轮全仓重构。

[新产品设计基线](../design/solver-product-foundation-2026-12-09.md)保存用户已确认的全屏工作台、分区滚动、绿色过牌、同一研究上下文，以及EV构成的真实数据要求；明确当前产品内 `/guide` 取代旧检索 `/guides` 资料。第三方图包留在本机.artifacts，不提交参考站策略数据或品牌资产。新UI未实现、旧UI未删除，后续先做实际能力审计和可操作原型。

### 验证

- `node --import tsx --test --test-concurrency=1 tests/game/preflop-ranges.test.ts tests/game/strategy.test.ts tests/solver/installed-strategy-catalog.test.ts tests/solver/preflop-study.test.ts`：13通过、0失败/跳过，23.36秒。包含实际小蓝图全部23决策/22弃牌/14翻牌/8全下分支及两条范围/账本交接；共享包校验、混频/阻断、旧策略持久化、明确登记选择及版本缺失也通过。没有启动Bot或原生重求解。
- `npm run build`：typecheck与Vite构建通过，273模块；只有既有大chunk提示。重置后核对工作区与分支，相关代码未变，复用该证据，不重复运行。
