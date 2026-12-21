# GPU 研究工作台与显存预检

产品从 7007e10 开始。按用户最新范围，仅交付 GPU 适配。CPU 容量工作由开发侧负责，本分支不修改 CPU 求解与预检。只使用本机浏览器验证，暂不推送、合并、打包。

| 已有能力 | 缺口与验收 |
| --- | --- |
| GPU 原生试算与分页查询 | 旧引擎 IP 范围更宽时影响到达权重。固定修复版，按原始 237/427 输入重算，核查权重。 |
| 试算弹窗 | 使用正式研究组件展示双方完整范围、组合、行动线和发牌，验证重开、换线、旧档提示。 |
| GPU 估算 | 核对显存上限、设备余量及求解侧同一准入路径。 |

## 实施与边界

- `contracts/solver` 选择 Solver 32e5b2186b122906cb5d4c12aca0b2f5a6b8318c 的 FP32 工作进程，包含 01f6e6d。Windows 组件来自同一源码，未修改数值核。
- `runtime/engines` 对相同冻结输入执行设备预检和求解，校验清单、收据和策略。只读进程锁定单一存档，逐页读取所有行动方组合，沿路径更新双方权重并核对联合概率。空闲 60 秒自动释放。旧版本只允许复用可验证的原始输入，重算生成独立存档。
- `src/modules/analysis` 从「GPU 研究」求解后进入 HuResearchWorkbench。权益复用 `runtime/analysis` 的精确摊牌枚举，按双方当前到达范围计算。策略档未提供逐手 EV、行动 EV、终局归因或公共牌聚合报告。目标停止依据 GPU 检查值，不作独立收敛认证。桌面研究仅接受修复后的主线组件，旧版半宽训练入口不启用。

## 本地验收

Windows、Chrome、Playwright、实际 CUDA 引擎，使用隔离目录，原产品存档未改动。运行数据、用户输入与截图均不进入 Git。

- J♦ T♦ 9♥，底池 20 bb，后手 90 bb，OOP 237 / IP 427。浏览器复用旧档输入，哈希一致。预检 1,789,786 个节点，需求 4510 MiB（含余量）。预算 4096 MiB 时拒绝并禁用求解，8000 MiB 时设备余量允许。DCFR 64 轮后自动进入工作台。
- Solver 的 `benchmarks/flop_pair/flow.py` 校验全部 49 张转牌，每张抽查一个河牌分支。旧档最大相对误差 0.7971369142，新档 6.41773553e-7，低于 3e-5 门槛。该检查覆盖策略权重传递，不构成逐手 EV 或全树收敛证明。
- 浏览器在 1536×836 和 1280×720 检查。顶部、左侧行动线，策略分组，切换 OOP/IP，双方权益曲线，过牌、发 A♠、下注 6.6 bb 并跟注、发 6♥、底池 33.2 bb、刷新恢复、走到终局、后退及重新打开均通过。
- `npm run build` 通过。`node --import tsx --test --test-concurrency=1 tests/solver/resident-position.test.ts tests/solver/desktop-resident.test.ts tests/solver/resident-flop.test.ts` 配置真实 CUDA 后 13 项通过，无跳过。
- `node scripts/solver-resident-browser.mjs` 配置主线组件与本机 Chrome 通过。覆盖从编辑器新建、超预算拒绝、CFR+、DCFR 目标停止、刷新、重开、加注与发牌。未发起 CPU 求解。
