# Windows 策略存档依赖预演

在切换 [桌面双 pin](../docs/desktop-solver-upgrades.md) 前，使用已审查的 Core 提交做一次离线主机检查。脚本会执行该提交的构建和 Python 代码，只使用可信源码。需要 Windows x64、Node 24 和项目现有依赖、Git、Rust 1.85.1 MSVC 离线缓存、Python、MinGW g++ 与 objdump。Resident DLL 的导入限于 kernel32 和 msvcrt。把匹配的 MinGW 放在当前终端 PATH 首位。离线目录须备齐 [Compact 脚本](stage-compact-trial.ps1) 列出的原名 Python ZIP 和三个 wheel，脚本会核对摘要。

在 Product 根目录运行。$Core 是 Core 仓目录，$Revision 是完整的 40 位提交号，$ExpectedStudy 是独立确认的 64 位 Study SHA-256，$Archives 是离线目录。先核对候选来源和下列第一条命令输出，保留独立的预期值。

```powershell
node desktop/pin-resident.mjs $Core $Revision
node --import tsx desktop/preflight-policy-stage.mjs $Core $Revision $ExpectedStudy $Archives
```

- 先用 [能力台账检查](../scripts/check-capability-ledger.mjs) 核对当前 reviewedPins、reviewedStudy 与运行时声明。候选来自 Git 提交的跟踪内容。给同一提交传入另一版本的不同摘要，应在构建前以 `Candidate Study digest mismatch` 失败。
- 仅在随机临时目录生成候选合同，复用 Compact 和 [Resident](stage-resident.mjs) 的实际复制、编译、握手与清单检查。用 [Product 校验函数](../runtime/engines/storage-target-binding.ts) 核对能力依赖。两次导入分进程使用打包的 Python，检查 CPU 三街及河牌锁定和窗口、GPU 翻牌保存与恢复入口、双方策略读取和混合求值入口。不会调用求解或初始化 CUDA。
- 成功输出中 `reviewed` 保留当前已审来源，`candidate` 表示本次预演，`files` 是各自存储能力清单项数。临时目录在退出时清理。基础命令不读存档。变更 Core 后用真实提交和重核的摘要再验，按升级流程分别审查双 pin、reviewedPins、reviewedStudy 和能力范围。

## 从 Product 服务重开公开合成档

要验证首策略、按需求值和空闲回收，在上述命令末尾一次传入两份夹具目录，按需再加公开宽范围夹具。所有阶段共用同一份临时构建。

```powershell
node --import tsx desktop/preflight-policy-stage.mjs $Core $Revision $ExpectedStudy $Archives $CpuPair $GpuPair $Wide
```

- 前两个目录分别提供 CPU、GPU 的 `policy.rls`、`policy.json`、同冻结来源 `full.rls` 和 `full.json`。使用有冻结来源回执、根节点可查询双席的公开小样。可选的 `$Wide` 提供 `policy.rls` 和独立的 `freeze-receipt.json`，只读核对历史合成档的游戏、策略、节点数及按需权益。旧档可能没有生产提交号。
- [预演驱动](rehearse-policy-sessions.mjs) 将临时双 pin 用于打包 [Product 服务](../runtime/server.ts)，并用嵌入 Python 验证错档 EV 与 EQ 缓存被拒。[独立进程测试](test-policy-session.mjs) 在临时资料目录终止一次已认证、尚未登记完成的导入，走本机 HTTP 恢复、另档导入和目录回读，逐手核对双席策略、到达权重、EV、EQ、动作 EV。EV 以 bb 计，EQ 用比例，数值绝对误差上限 2e-6。取消一个已接受的请求后，另一席仍须读到原档结果。
- 两次重开各启一个新 Node 进程，复用同一资料目录。分别在独立 EQ 和后台根任务结束后观察 20 秒空闲回收。状态查询不应延长缓存寿命。运行中和用户主动暂停的根任务保留，失去缓存的完成态显示为 `evicted`。
- `replay.sessions[].ms` 记录单次墙钟。服务启动计至监听，首次策略从 HTTP 请求到完整解析，包含首次挂载与启动 Python。按需 EQ 在 EV 前请求，包含首次混合进程启动。暖查复用同档进程。退出计至服务关闭。进程工作集为一次采样求和，可能重复计算共享页。没有清系统缓存，不据此估算安装版启动或宽树性能。
- 覆盖范围截至本机 Product 服务和打包读档器。没有启动桌面壳、浏览器、真实求解、CUDA 或冻结源回收，不覆盖正式安装签名与升级。
