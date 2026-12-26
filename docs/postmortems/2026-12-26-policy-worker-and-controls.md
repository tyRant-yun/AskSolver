# PM-017｜v0.3.9 GPU 新算缺少 Study，校验选项布局回归

2026-12-26（UTC+8）。[Product #155](https://github.com/tyRant-yun/AskSolver/pull/155) 合入的 [v0.3.9](https://github.com/tyRant-yun/AskSolver/commit/d43a599fafce21b2bee6821f98fe009754a65ee0) 已撤回。原包服务与原启动代码均复现。两条缺陷独立，候选修复与正式安装验收分开。分发处置见 [PM-018](2026-12-26-withdrawal-and-channel.md)。

## 触发与影响

- 在 Windows 选择 GPU 翻牌、策略存档并预检。核对原七件发行物、两张票据及 608 个文件后，以原包 Node、服务和 Python 运行隔离小例。认证请求 456 ms 返回 HTTP 422，`CUDA_PREFLIGHT_WORKER_REJECTED`，worker 退出 1，模块加载失败。设备与显存测量均空。此例未开始训练，未验证旧 WebView2 窗口，不能推断显存不足。另以同版本 worker 复现两种预检和保留源恢复缺少 `study`。
- 计算设置里的“全存档字节校验”被拉成长条。在 0.4.0 同源设置页 `4ecffcf` 上，GPU 勾选框 360×38，CPU 英文 768 px 宽时选项左偏约 55.2 px。未证明此样式改变了求解数值。

## Know Why · 新命令抵达了旧的启动分支

[3a16688](https://github.com/tyRant-yun/AskSolver/commit/3a166881f67aba29c32170e929fa25bf9321aa39) 引入策略专用 GPU 路径。[预检和新算](https://github.com/tyRant-yun/AskSolver/blob/d43a599fafce21b2bee6821f98fe009754a65ee0/runtime/engines/resident-flop.ts#L1128-L1138) 生成 `--direct-policy-study`，[恢复](https://github.com/tyRant-yun/AskSolver/blob/d43a599fafce21b2bee6821f98fe009754a65ee0/runtime/engines/resident-flop.ts#L1339) 使用 `resume-policy-study`。[runWorker](https://github.com/tyRant-yun/AskSolver/blob/d43a599fafce21b2bee6821f98fe009754a65ee0/runtime/engines/resident-flop.ts#L349-L371) 仍扫描旧的 `--direct-study` 和 `resume-study`，新命令失去来源校验、Study 根注入和直写保存的超时及失败处理。

[workerCli](https://github.com/tyRant-yun/AskSolver/blob/d43a599fafce21b2bee6821f98fe009754a65ee0/runtime/engines/resident-adapter.ts#L96-L114) 用隔离 Python，只有传入根时才将已核验目录插入模块路径。正式包里存在 study-runtime，清单与摘要检查也可成功。即使 solve 启用了数值依赖，仍缺少这个独立目录。从 Core 源目录直接运行、导入已有档案、单测只检查 flags 均越过了这道边界。恢复另有第二层问题，原任务保留冻源后，普通结束路径不能证明哪个失败任务可转为已保存。

[cc5b427](https://github.com/tyRant-yun/AskSolver/commit/cc5b42741a397bf184a95c265b1ba96f444eafc0) 简化存档选择时去掉 GPU 的 saveOptions 容器。局部 checkbox 规则失配，通用文本输入框尺寸生效。CPU 另受同行按钮布局影响。原布局套件 7/7 通过，没打开这两个设置逐项测量。布局回归与缺库没有因果关系。

## 为什么审查和 CI 没有拦住

| 已核证据 | 实际覆盖与缺口 |
| --- | --- |
| [Core #56](https://github.com/tyRant-yun/AskSolver-Core/pull/56) 的 [correctness](https://github.com/tyRant-yun/AskSolver-Core/actions/runs/51887574286/job/160421187146)、[PR evidence](https://github.com/tyRant-yun/AskSolver-Core/actions/runs/51887574257/job/160421186997) 和 [合入后 evidence](https://github.com/tyRant-yun/AskSolver-Core/actions/runs/51935373222/job/160573590598) | 最终 head `7af4513` 与合入 `d950690` 同树。后两份日志的 Study 段各运行 76、跳过 1。[load_tests](https://github.com/tyRant-yun/AskSolver-Core/blob/d950690da043c999e5c6b182f7d1a387fee853f9/study/test_stream_eval.py#L222) 包含模拟设备的策略 worker。按该树与环境定位到 [HardwareLifecycle](https://github.com/tyRant-yun/AskSolver-Core/blob/d950690da043c999e5c6b182f7d1a387fee853f9/study/test_direct_lifecycle.py#L361)，该硬件例覆盖旧 direct-full。原四档和四轮实卡记录属于较早的 `942c48e`。均未经过产品的 Windows 启动适配器。 |
| [#155 最终作业](https://github.com/tyRant-yun/AskSolver/actions/runs/51940088456/job/160588438411) 和 [#157 最终作业](https://github.com/tyRant-yun/AskSolver/actions/runs/51945750288/job/160606212784) | 各自 PR head `057f50a`、`9451743` 分别与合入 `d43a599`、`15e2a5f` 同树。各核对 175 个快照文件，交付判断 25/25，类型检查及三组合同通过，263 个成功标识中 59 个为必需项。文档检查和不可变源仓核对按条件跳过，后者对照源提交为 0。独立 worker 合同不在该快照选择中。现场回执单测验证判断逻辑，未运行实际安装、GPU 命令或控件渲染。#157 改发布资料和测试夹具，未改引擎。 |
| [#155 自述范围](https://github.com/tyRant-yun/AskSolver/pull/155) 与[存档证据矩阵](../research/policy-only-pre-release-review.md) | 本次获准豁免发行验收，已披露 Windows Sandbox 识别 WebView2 失败、未做完整安装及旧通道差分验收。独立配置启动成功和五份档案的导入重开无法证明 GPU 新算。主控仍把“可读已有档”外推到“可从产品新算”，没有追到进程边界，也没要求逐控件操作。PR 缺少对应的 Know Why / Know How 证据映射。即便有此次豁免，隔离 Python 导入与实际渲染两条轻量检查仍可执行。 |

## Know How · 在失败的边界回归

1. `0ac42bb` 统一 命令合同 `runtime/engines/resident-worker-contract.ts`。操作、目标、已核目录、数值环境和保存预算来自同一请求。缺模块提供修复安装提示，保留真实容量证据。用同包对比，旧版在导入处失败，候选加载后坏租约到达身份拒绝。隔离用例故意在 CUDA 前停止。恢复登记只允许匹配原任务、输入、GPU 策略和保留源，不能由迟到请求覆盖。
2. `6f7cd7c` 将复选框从通用输入尺寸中排除，共用勾选和标签布局，分开 CPU 操作行。新增两例旧页 0/2，修后含 Compact 的全文件 9/9，GPU 16×16，CPU 英文上述偏移为 0。测中英文 1366、768、360 px，检查文字与点击区域、提交参数、在途禁用和拒绝后恢复。拦截预检只能证明请求语义。
3. `936be6b` 在[产品 CI](../../.github/workflows/product-evidence.yml) 的 solver 组登记 `tests/solver/resident-worker-contract.test.ts` 的 `Resident worker modes bind isolated Python dependencies`，另按设置及样式影响运行 [ui-layout](../../tests/journeys/ui-layout.spec.ts)。复现命令为 `node --import tsx --test --test-concurrency=1 tests/solver/resident-worker-contract.test.ts`，再以 `VITE_COMPACT_TRIAL=1` 运行 `npm run e2e -- ui-layout.spec.ts`。必须真实通过“研究计算 GPU 全存档字节校验的中英文布局与预检选项”和对应 CPU 用例。缺项、跳过、重试才成功均不能放行。
4. G2、G11、G12 仍须用同一候选实包，在隔离 Windows 数据根从界面新建、预检、训练、保存、关窗、重开，核对两席策略和 EV/EQ，另验保留源失败、重试、错档、再次重开。记录机器实测与质量目标，轮数触顶不可标为收敛。发行票据只证明身份。未过门前不得据本页声明已发布修复。

## 0.4.0 候选的首个实包复验

`05c2085fb872d95ccc1cd8be6456638b415730e5`，UI `42c73befbc860e9f58bd48a503eefb70ccaa3e2c`，本机临时签名安装，Win32 + CEF。公开合成小例为翻牌 5h Jc 7c，AsAh、KhKd 对 QdQs、8h8d，各权重 1，共四对相容组合。底池 500 cbb，有效 10000 cbb，最小下注 100 cbb，翻牌过牌或下注 250 cbb，无再加注，后两街过牌。100 cbb = 1 bb。

- 预检。1 MiB 上限拒绝并禁用开算。8000 MiB 通过，778 ms，估算 404388152 B，已有 CUDA、NVML 测量。设备名在求解回执可查，预检界面仍显示未提供。
- 训练与质量。DCFR E6M9，14412 节点，固定四轮，训练 14.168 ms。源 checkpoint 的 halfPct 约 0.326598，未设收敛目标。
- 保存。作业 4.296 s，写出 8603 B，状态 saved，writer-and-index 与抽样读取通过。导出与其他阶段可重叠，不能相加。窗口已显示根与下注分支双席数值，不能据此推断全字节校验、重启恢复或正式发行已验。

再用同一包的第二个输入，三街 OOP 唯一下注尺度均为 50%，57042 节点，界面选 independent-full。在隔离副本中短暂占用新产出的原生文件，观察到 WinError 32 与 recovery。解除占用后，重启前后冻结源三项摘要相同。点击恢复登记，原任务变为 saved，仍为四轮，未重训。归档 15933 B，archiveByteVerified 为真。重开后双席数值可见。两份档案分别以随包 MCP 核对根与 250 cbb 分支，第一份独立复算 40 项的最大绝对差约 1.975×10⁻⁷。全字节校验不能证明每一行语义，也不替代第二份档案的独立完整求解对照。同期 CPU 中文路径失败见 [PM-024](2026-12-26-compact-path-encoding.md)。

### 预检通过也要知道选中了哪张卡

RC5 的预检没有充分展示设备型号和预算取值依据。仅核“有剩余显存”无法核查用户所见的 GPU 与实际测量对象。候选 `58d4b6f` 沿用原设备匹配与预算计算，补可选短型号、CUDA / NVML 各自原始值及取小来源。后端 15 项、布局 10 项和三种宽度双语受控界面已核对。型号只作说明，不能作为设备身份或额外显存承诺。实际安装的设备预检尚待复验。
