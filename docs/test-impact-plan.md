# 按影响面选择测试，而不是每轮重跑所有测试
`test-impact-plan.mjs` 是只读规划器；不会运行测试、求解、调用付费模型、安装或发布。输出 `run / reuse / not-required / blocked`、受影响路径、现有 Product 契约文件、当前可选择的浏览器旅程和原因。它不是新的放行门禁，也不替代已有 Build / Field / Core 验收。

## 需要判断影响范围时
在待审计仓库的工作目录取两个完整提交 SHA，然后调用 Product 的脚本：

```powershell
node scripts/test-impact-plan.mjs product BASE_SHA HEAD_SHA pr
node /path/to/AskSolver/scripts/test-impact-plan.mjs core BASE_SHA HEAD_SHA pr
node scripts/test-impact-plan.mjs product BASE_SHA HEAD_SHA release
```

将 BASE_SHA/HEAD_SHA 换成完整40位 Git SHA；审核 commit diff，不能用工作树内未提交的代码或过时测试回执替代。可加 `--available=browser,windows-desktop,node/python` 明示本轮具备的环境；显式缺失的必需环境变成 blocked。可以把 windows-cuda 或 matched-windows-cuda 等加入清单，但不能伪造环境。Provider 密钥/新真实调用只在改动实际 provider 路径或专门验收 AI 质量时使用。

发布阶段或显式指定现场收据时列出相关 field-acceptance 观察项；提供 `--field-receipt=receipt.json` 后由**原有独立验证器**核验候选 SHA 和证据，只有实际通过的 field ID 可显示 reuse。普通 browser/native/pack 行绝不能因为某个 field ID 复用而自动判定验收通过。其余行不接受任意 JSON 声称已通过；若已有正式收据，由维护者在相关真实门禁观测中核查 exact candidate+inputs+runner+installer digest 再复用，未核实的仍为 run。判断是否需要新求解时先冻结现有真实档：保存/查询/格式兼容不一定需要新训练；变更训练、精度、容量、内存或速度声明则需要同树、同输入、同质量、同设备的独立测量。

发布阶段始终列出宿主、打包和升级验证。使用上一个稳定版到当前候选的完整差异选择其他检查。缺少差异时保守列全。最终发布要求由真实发布脚本判定。

各行含义
- `run`：本批具有该风险，建议选择对应检查，已有同条件证据可直接复用。对跨域材料选测时允许在共同候选中一次执行多个路径的并集。
- `reuse`：已由对应可信验证器核验的同候选证据，仅对相同观察项有效。
- `not-required`：目前没有识别出该风险。不是通过，也不能用作发版新能力证据。
- `blocked`：明确缺少运行环境或证据被拒绝；不能以跳过或降低门禁结束。
- `review`：无法从文件路径充分推断影响面，人工审查调用图、组件 pin、兼容性；不是要求盲跑全部。对实际性能声明可显式加 `--performance-claim`，先审定哪些 engine，避免只有 UI 变更也误跑 GPU。

先按用户要求建立验收覆盖，再用本规划器选择执行范围。路径判定、链接校验、局部测试 PASS 只证明相应检查，不代表需求全部实现。文档检查还应核实承诺的内容和信息架构；网页样式或资源交付改变时，用当前和受支持的历史资源组合检验实际部署缓存兼容。工作台布局改变时按受影响的真实页面、tab、语言及代表性窗口尺寸验证几何和交互，不需重复求解；启动提示验证可更新、已最新、跳过、已读和忙碌等实际状态。只执行本次相关反例及受影响路径，既有同身份有效证据可复用，未执行不记 PASS。参见 [PM-027](postmortems/2026-12-27-requirement-coverage.md)。

验证场景例子：文档不触发真实训练；字典/持久化变更不触发付费模型或数值 benchmark，但必须走浏览器/native 生命周期；CPU 算法变更不触发 GPU 训练；GPU kernel 变化需实际 GPU 正确性及同输入性能。公共 archive schema 变更须覆盖双方 producer 的真实 reader；旧档可复用，不能只用构造 JSON。打包脚本必须验证实际包和升级行为，不能以 web UI 测试代替。发布使用一个确切候选，真实包、冷启动、可读档、保存后回读、升级的证据必须对得上，不变部分才允许经独立验证复用。

当前保留的确定性门禁不会因为此规划器增加/减少任何必测条目；需要把它接到发布 orchestration 时先审核分类和真实收据的来源，尤其是 Core/Bot 跨仓变化及多仓 pin。单次计划针对一个 Git diff；多仓改动可由 orchestrator 对各仓结果取并集，同一 suite 能复用的候选/输入/身份只执行一次。历史测试、研究数据与真实 release witness 不可互换。


## 公告通知专项

`notice-browser` 是签名公告、远端信任恢复、本机任务已读、授权与界面状态的专用真实浏览器见证。公告契约、runtime、renderer、签发验证脚本或该测试改动时要求执行；无关 UI 变更不自动触发它。正式候选仍要求按计划执行。见 `docs/notice-center.md`。
