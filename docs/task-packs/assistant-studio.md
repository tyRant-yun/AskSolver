# 研究助手改版

产品基线 2810302。用户要求正式产品集成和真实场景验收。当前截图与代码证据及责任分工如下。

| 现状与缺口 | 变更与负责人 | 验收 |
|---|---|---|
| 顶栏 15 覆盖助手 11，拖动逐次布局并 setState，选牌和对话脱节，核验结果仅文本 | 主 Agent 维护共享合同、嵌入服务、界面、交互证据与集成 | 真实研究页顶边拖动收放、四花色、明确选择、查解定位、可视证据与追问 |
| 页面卸载丢失密钥 | 独立 Agent vault 维护新增 profile 服务和设置面板、专属测试 | 临时凭据、DPAPI 重启恢复、地址绑定、损坏拒绝、删除 |
| 只校验菜单合法性 | 第二名独立 Agent planner 维护新增规划模块和编辑视图、专属测试 | 范围与牌面、SPR 路线、档位、手调后重预检和确认 |

仅主 Agent 运行测试。既有 desktop/test-research.mjs 不覆盖以上行为。先测 ui-layout.spec.ts 和局部合同、恢复，再用隔离桌面服务、临时模型协议端与真实求解器走选牌、核验、编辑预检、确认和回读。仅用合成测试密钥与非私人输入。每阶段单次，遇错停止，查因修改后仅重测受影响项。每次至多 10 分钟，浏览器与求解串行，限制一手小样本。E:/Riverline/repos/.worktrees/assistant-studio 初始跟踪源文件 30720023 字节，.qa-assistant、dist、node_modules 初始不存在，临时输出与 TMP 放在本工作树独占 .qa-assistant 下。C/E 可用 150828195840 / 56571174912 字节，暂存峰值预算 4 GiB。仅复用现有依赖，清理本次产物，未获远端写入授权。
实际使用已忽略的 .artifacts/assistant（含 TEMP 和 TMP）替代 .qa-assistant，初始为空。布局入口另生成 .artifacts/test-runs 和 dist，初始均无。用户已授权通过后推送、PR、合入 main，不发布。
首次布局入口在 JSX 解析阶段停止，补齐预检回调括号后 tsc 通过，完成样式后执行布局检查。

## 接纳记录

Windows 本机 Node 24。npm run e2e -- ui-layout.spec.ts 共 7 项通过，无跳过。node --import tsx --test --test-concurrency=1 tests/solver/agent-*.test.ts tests/solver/research-model.test.ts tests/solver/tree-planner.test.ts 共 29 项通过，含真实 DPAPI 绑定、重启、删除与损坏。基础检查产物 dist 1632785 字节，.artifacts 5650682 字节，批量删除被自动审批阻止，收尾单独核对。C/E 可用 150816354304 / 56560746496 字节。

桌面门用 desktop/test-assistant.mjs 和可信的 0.2.0 payload、对应 launch config。只复用未改原生组件，临时目录按次独占并在 finally 清理。模型采用回环协议测试服务，不向第三方发送数据。样本为 2c7dJh9s4c，OOP AcAd，20 bb 底池、80 bb 后手，单线程 20 轮，用于操作和数据链路，不能判断策略收敛。最终提交、真实浏览器身份及清理结果由 PR 与本机交付记录绑定。
桌面检查 fafdd1b 已通过顶边收放和窄屏检查，但服务商精确标签包含选项，补充显式控件标签并等待恢复的地址后继续。
250bdd0 通过密钥恢复和实际预检。编辑用例误选工作台隐藏的同名控件，限定研究助手区域后继续，调整行内牌片布局。
3a34c03 桌面旅程通过。检查界面后增强主按钮、微量频率与贡献的可读性，补验顶边直接命中，收紧定位和预检的牌面校验，补全深筹码河牌满池选项。tree-planner 5 项和 agent-selection 1 项通过，含新增的两个回归用例。变更涉及实际展示和预检，冻结后按相同输入对干净候选执行桌面旅程。

## 普通结果读数调整

基线 84547d5。助手卡片和工作台有多个数字格式化入口，微小量显示为科学计数、区间或负零。主 Agent 统一 AI 卡、节点策略和 EV 构成的可见标签，绝对值小于 0.01 bb 或 0.01% 显示为零。保留边界、缺失值、完整核验、编辑和求解输入。单人维护 src/modules/analysis 的显示函数和调用点、tests/solver 与 desktop/test-assistant.mjs 的对应检查。

测试计划为边界值、类型检查及一次干净候选桌面流程。复用上述隔离样本，在真实存档核对极小贡献与非零主行动。仅对可见数值断言，复用 PR 51 的布局检查。临时目录 .artifacts/assistant 与依赖联接初始不存在，结束后清理。基线跟踪文件 30849663 字节，C/E 可用 145213747200 / 56533340160 字节。
node --import tsx --test tests/solver/combo-strategy.test.ts 共 3 项通过，npm run typecheck 通过。后续桌面记录以交付收据绑定的干净提交为准。
