# CPU 并行加速正式产品交付

2026-12-09 用户要求先完成CPU加速交付，再讨论完整预制策略库计算与内置。本包只做CPU产品集成，不启动大规模预计算，不集成GPU/神经模型，不重做UI设计。

## 责任与来源

原产品执行聊天唯一负责产品源码、组件快照/锁、必要验证与本地提交，主 Agent 负责范围与独立交付检查。源CPU切片已验证并提交 `d6e762e68ec633c48ee3125e507f04e2be03baa8`（E:/riverline-solver）。GPU之后的a12ac3c不在本包接纳范围。源仓当前可能位于更新提交，不能以当前工作树直接覆盖组件；从精确提交提取/核对，不切换或破坏其现有工作。

复用源仓 `docs/PERFORMANCE-CPU-GPU.md` 的证据：同1176/方三街输入、0.5centibb目标，worker完成83.324→11.859秒（7.03x）；含独立冷页86.017→13.577秒（6.34x）。这是特定输入证据，不承诺所有树同倍数。旧profile语义、模型/原生身份保持。

## 完成行为

1. 按精确源提交更新产品组件快照和components.lock.json，遵循既有生成/同步机制；只引入必要源变化和小型来源记录，不把GPU脚本/训练集/原生解/日志整仓拷入。
2. 产品标准Solver构建可显式支持已验证parallel功能，用户不需要手工换performance-probe；仍运行既有worker/原帧与作业服务。默认启用受控CPU并行，建议本机16线程且预留交互资源；其他机器依据实际可用逻辑核选择合法范围，提供清楚的单线程/线程数覆盖入口。可采用已有配置/env方式，无需新建复杂设置页。不能仅设RAYON_NUM_THREADS，worker实际使用RIVERLINE_SOLVER_THREADS。
3. 启动的worker实际hello/summary包含execution线程/后端信息，产品能够核对或记录，质量详情中有简洁实际执行信息；不只显示配置值假装并行已启用。单线程兼容、错误配置与未编译parallel需清楚处理，不能吞错回退伪称加速。
4. 保留既有预检/内存/时间/取消/保存/节点查询/原生恢复/原手来源和权限。并行只加速同问题，不增加同时重型作业数，不改数值目标或截范围。包含源schema9特定重载/分页容量修复，旧型号门不扩大。
5. 构建完整前后端并给用户可直接使用的隔离体验服务，独立端口/数据在.artifacts，保留一个服务供体验，明确PID/目录/停止重开方式。不能只交源码或旧5368地址。不得启停日常5174或覆盖默认用户库；选择空闲端口，若复用旧预览先核对身份/空闲/目录，不误杀其他服务。

## 主验收

开工先在本文补实际缺口、文件与旅程简表，然后实施。源数值/性能基线直接复用，不重跑单线程83秒或整套源数值。产品需实际证明：新建合法研究→预检→真实并行worker求解到共同质量/明确状态→策略与范围/EV查询→保存→重开同结果，实际execution线程数符合配置。优先用已有宽范围输入的一次并行求解作集成证据；如其资产不可用，明确生成同模型研究输入，不能冒充旧来源。不能仅用小河牌页截图证明宽树性能已接通。

再以轻量进程或既有测试确认单线程兼容与运行取消，不重新建多个宽树。组件确实更新，运行一次npm run components:check；冻结后一次受影响构建和接口/旧解读取小门。无Bot/策略模型变化不跑全强度/全浏览器/MCP/全SHA/损坏恢复矩阵。失败只重跑受影响检查。

唯一结果追加本文：源码与源提交、构建/运行配置、实际execution、真实求解时间/质量、查询保存恢复、命令和结果、风险、本地产品提交以及当前体验地址。现有未提交用户文档、设计稿/原型与父聊天任务包变更保留，不夹带提交。不推送、不安装、不改云/GPU或全局环境。

## 开工接入表

| 实际缺口 | 本轮文件/落点 | 主验证 |
| --- | --- | --- |
| 产品固定worker尚无CPU执行配置 | 精确源快照/锁、solver-tool与package构建入口、process-runner执行选择 | 实际hello/summary线程一致，单线程可覆盖 |
| 质量详情无真实执行信息 | 独立execution合同、RealSolution可选元数据、业务完成落库及质量详情 | 新结果实际backend/threads可见，历史无字段仍可读 |
| 源性能收益尚未变成产品旅程 | 隔离数据/服务，一次宽范围同质量并行输入 | 预检→求解→策略/范围/EV→保存重开；旧解/取消轻量门 |

仅从d6e762e提取固定文件，不接GPU后续提交；原未提交记录和设计稿保留。产品主执行者独占本轮修改。

## 唯一交付结果（2026-12-09）

本包已完成正式产品CPU接入。组件精确固定到源`d6e762e68ec633c48ee3125e507f04e2be03baa8`；从git对象提取，未切换/修改源仓，未接纳GPU后续代码。新增execution源文件及已有固定文件差异同步，旧协议/features/schema/模型/native身份保持；schema9重载/分页4GiB修复随源切片接纳，旧profile门未改。原未提交状态/首版验收/父任务文档和设计原型保留。

- 标准`npm run solver:build`现在构建parallel正式worker；另留`solver:build:single`。产品每次启动worker默认使用`min(16,max(1,availableParallelism-2))`线程；当前机器实际16。可用`RIVERLINE_SOLVER_THREADS=1`或合法核数覆盖；不依靠RAYON_NUM_THREADS，不增加求解槽。
- `cpuExecutionSchema`验证实际hello；线程须等于请求值，保存summary须与hello一致。结果可选`cpuExecution`字段保存真实backend/threads/parallelCompiled，质量详情显示实际信息；旧解无字段仍兼容，不补数值。无效配置和未编译parallel时多线程请求明确失败。

### 实际旅程与耗时

输入来自源`.artifacts/cpu-gpu/main.input.json`的只读副本（明确为源性能研究输入，非认证策略库），保持schema6、1176组合/方、2c7dJh、2BB底池/20BB后手、三街固定下注100/150/225centibb。产品业务创建case/spec，双方权重1按业务万分比输入10000再还原，质量目标NashConv底池比例0.005，对应native可利用性0.5centibb=0.005BB；5000轮/120秒预算，没有删牌或放宽质量。

实际作业`real-job-7094cc44-4117-4408-869b-9cf4f89cd2ea`完成80轮、质量达标，可利用性**0.004381332397460937BB**。hello与summary验证为`upstream-dcfr-cpu-rayon/1`、**16线程**、parallelCompiled=true。产品持久作业queued→completed事件间**26.665秒**；源worker summary到写摘要前**19.297秒**，其中保存0.840秒、冷重载1.193秒、首节点投影0.0145秒。产品作业含排队/启动/协议/制品发布及业务存储开销，不能与源worker11.859秒直接混作同口径倍数；源同输入单线程83.324秒/并行11.859秒、含独立冷页86.017→13.577秒证据复用，不重跑大单线程。

策略和真实行动EV已查询（例如首行两个行动EV均为实际有限数），双方范围/EQ/EV分布在真实UI读到；保存`study-e5400aa3-f250-43ee-b404-e0ddbbbb65a7`，页面刷新重开同结果，执行字段仍16。旧真实解`real-solution-20a0e92a-4fb3-4f25-9075-d498d0f99497`业务读取及旧保存研究矩阵打开通过；浏览器pageerror为空。查询60.8ms为已缓存页回读，不能称冷启动速度；完整双方范围仍须分页加载，CPU迭代加速不代表查询全链同倍速。

主旅程只求解一次：`.artifacts/solver-cpu-product-20261209/check.mjs`在完成后读取遭一次ECONNRESET；复用已完成job继续，未重解。后续检查脚本最初误读EV字段为ev/inputWeight，修正为真实合同evBb/conditionalProbability；范围页30秒等待不足，延长到120秒完成读取。最终`resume.mjs`保存重开及旧解读取通过；这些初始失败未写成全程一次通过。证据`result.json`、`checkpoint.json`、`cpu-quality.png`、worker实际input/summary/native留在隔离目录，不提交用户/数值大制品。

### 检查与版本

- `npm run solver:build`：release/locked/parallel正式worker编译通过。
- `npm run components:check`：170固定文件通过（本包组件确实更新，执行一次）。
- `npm run build`：typecheck＋正式前端构建通过，build `2026-12-09T01:50:13.708Z`；仅已有体积提示，无构建错误。
- `RIVERLINE_SOLVER_THREADS=1 node --import tsx --test tests/solver/process.test.ts`：3通过，完整握手/保存查询制品、早取消、异常/中断保持非完成。实际并行默认下单独early cancel检查1通过。
- `node --import tsx --test tests/solver/cpu-execution.test.ts`：1通过，默认资源/单线程/非法配置/能力一致性。初次把该测试和显式THREADS=1进程检查一起运行导致默认值断言失败，独立移除覆盖后通过；未为该问题修改产品逻辑。
- `git diff --check`通过；未跑全Bot/全MCP/全数值/损坏恢复矩阵，源数值基线复用。原生模型未扩大。产品代码版本为本文所在功能提交（最终答复给精确提交）。

### 真实体验服务

- 保存的完整范围CPU研究：http://127.0.0.1:5370/solver/real?study=study-e5400aa3-f250-43ee-b404-e0ddbbbb65a7
- 新建研究：http://127.0.0.1:5370/solver/real?new=1&template=guided-turn
- 交付时运行中，PID **22720**，数据`E:\poker_coach\.artifacts\solver-cpu-product-20261209\data`。实际当前后端源码与上述正式dist同时由该服务提供；不使用旧5368地址冒充本轮服务。`preview.json`记录启动、构建与目录。
- 停止：核对PID仍是本体验后`Stop-Process -Id 22720`。重开：`node --import tsx scripts/study-preview.ts --port 5370 --data .artifacts/solver-cpu-product-20261209/data`。线程覆盖在启动这个服务的进程环境设置，日常5174不启停、默认用户库不访问。

CPU收益已接入，尚未计算/内置完整预制策略库；GPU/NN未开放。性能数值只适用于指定输入和当前环境，不承诺全树统一7倍。
