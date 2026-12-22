# 桌面求解器升级

## 固定版本

Compact CPU 的原生构建与运行时握手共用 `contracts/solver/compact-worker.json`。
GPU worker 和读取其物理策略的 Study 模块共用 `contracts/solver/resident-worker.json`。
两份文件可以独立升级。旧模板和独立 CPU 仍按 `components.lock.json` 的来源构建。

在产品根目录运行下列命令。第二个参数用已交付的完整 Git 提交号。
省略 `--write` 可以只查看候选版本与 Study 指纹。

```powershell
node desktop/pin-resident.mjs ../riverline-solver f488f96aae4efd1fde5af2a1c93fb273c2a18457 --write
```

脚本从提交读取源码，不读取工作树里的构建结果。检查版本差异后再提交。
使用合并提交或 squash 后，需确保选定的提交在全新克隆中可获取。

## 协议边界

- 多尺度 CPU 使用 `compact-study/2`，从当前公共牌所在街直接起算，按顺序只提交剩余街的菜单。河牌单线程。固定金额和自定义行动路径保留已有语义与入口。
- 桌面桥接调用同版本 `candidate.run`，由 Solver 完成预检、存档和发布前复核。CPU 默认精简，翻牌使用 S3 physical-2，转牌和河牌使用无损 current-1。档位体积目标仅供参考，仍检查实际内存、磁盘和研究库配额。

- `resident-worker-pin.ts` 维护运行模块清单。构建按提交枚举 PTX，并对照 Solver 自己的 `build_hash()`。新增 Python 运行模块时更新共享清单。
- `runtime/engines/resident-adapter.ts` 定义启动方式、布局参数和回执校验。Solver 选择适用的计算路径。工作台只接收策略、进度和研究数据。
- 预检和求解传入同一组布局参数。压缩训练表、完整物理策略和可选研究档案分别计量。GPU 的 EV 查询仍逐手对照原始策略，使用 S3 Full 保留精度。计算本身不生成这份附加档案。
- 需要同时试用两个引擎时，给 `desktop/prepare-trial.ps1` 传入 `-ResidentSolverSource` 和本地 Solver 路径。不传该参数仍可单独准备 CPU 试用。更换 GPU 版本时使用新暂存目录。

## 最小复现

遵守仓库实验规则。只有既有证据无法覆盖接口变化时才启动对应验证。
CPU 可以使用 `python -B -m unittest study.test_candidate_pipe` 核查提前退出。
GPU 接口验证可取 Solver 的 `test_resident_layout.fixture()`，在独占临时目录暂存 worker 和 Study。
使用产品的 `residentApi`，1 GiB 显存预算、60 秒、DCFR 两轮，按顺序调用
`plan → solve → evaluate → study`。检查预检布局与训练回执一致、重开根节点
`evaluationState` 为 `ready`。关闭会话并删除临时目录，核对所在卷可用空间。
两轮样本只验通信和存取，不能用于判断收敛或性能。
