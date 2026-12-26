# 本机任务监管器

独立模块 `asksolver.local/jobs`，Go 1.24 语言级别，标准库。当前验证平台为 Windows amd64。供单个 Go 宿主中的多个工作区共用，未注册路由、未改正式写权或发行载荷。测试只模拟 GPU。真实适配只允许对隔离副本做一次 Compact CPU `verify`。

## 运行

在本目录用已有的本机 Go 工具链运行。构建缓存与临时文件应置于本次实验的独立路径。

```powershell
$env:GOWORK='off'
$env:GOTOOLCHAIN='local'
$env:GOPROXY='off'
go test -timeout=45s ./...
```

可选真实读取用 `AS_JOBS_VERIFY_ROOT` 指向已核验、独立复制的载荷目录，其中仅需 `compact/`、`compact-entry.py` 与公开 W1 河牌 `full.rls`。在本机证据目录提供复制和校验脚本。禁止直接指向发行目录或不受信的可执行文件。

```powershell
go test -v -count=1 -run '^TestCompactVerification$' .
```

没有设置环境变量时该用例跳过。公开样例为 5164 字节、18 节点。输入文件 SHA-256 与期望 manifest 摘要在测试中分别固定。程序以隔离 Python 的 `-I -B compact-entry.py` 读一次 UTF-8 JSON，关闭 stdin，检查 verifying → saved 两行、退出码、档案身份及读前读后摘要。返回的 study 指向原有验证结果，不发起训练或注册新研究。这个协议不适用于策略档懒读、Resident 或交互式训练取消。

## 调用边界

- 宿主为这一组工作区建立一个 `Open(绝对私有目录, Limits, Worker)`。目录写锁在最后一项退出后释放。不得复用 Node 的目录。非 Windows 无锁时拒绝打开。每个实例只监管本实例内的 CPU 与一块模拟 GPU，不提供多进程设备仲裁。
- `Submit(ctx, Request)` 的 context 约束准入。接收后任务独立于请求连接。标识由 workspaceId、UUID jobId、attempt、inputSha256 构成。宿主负责校验权限、输入和执行器绑定。相同请求重复提交只返回旧回执。同工作区同 ID 只允许在 failed、cancelled 或 interrupted 后显式将 attempt 加一，其余参数不能变。saved 与 recovery 禁止重跑。不同工作区互相隔离。
- `Get`、`Cancel` 和 `Watch(ctx, identity, after)` 要求完整标识。取消已有终态只重放回执。运行取消先标记 cancelRequested，worker 回收完毕才变 cancelled。Watch 按尝试返回更新的 revision 或终态，慢读者可合并中间状态，客户端断联不取消计算。无每轮推送或无限事件缓冲。
- `List(workspaceID)` 返回 [computeJobsReply](../../../contracts/compute-jobs.ts) 的严格子集，最多 12 行，运行优先，每 ID 仅最新尝试。排队使用 running + queued 阶段，内部的 revision、forced、attempt 不塞进 TS 行。原有 TS cancel 命令只有 id，接入时需绑定已观察的尝试，无法证明时拒绝，不能直接取消最新尝试。
- CPU 与 GPU 各至多一项在执行。每引擎 FIFO，共享线程与内存扣除交互保留量。MaxActive 为排队加执行总数，范围 1 至 12。预算过大立即拒绝，暂时不足等待。取消队首会重新调度。这里是声明式准入，尚未实测限制实际内存或探测设备余量。
- 可信 worker 必须遵循 context，退出前回收全部资源，成功只返回已独立认证的 StudyKey。进入不可中断的提交前调用 `protect()` 并检查结果。取消与保护共用同一把锁，保护先到则 Cancel 返回 ErrProtected。Close 先停收并取消队列与可取消的运行项。调用者等待超时后仍持锁，需继续等待 Close，不能假定已退出。自定义 Go 回调若永久忽略取消，宿主无法安全强制结束该 goroutine。
- Windows 只读子进程在创建时通过 JOB_LIST 绑定 KILL_ON_JOB_CLOSE，只继承 3 个管道句柄。stdin 上限 64 KiB，stdout 1 MiB，stderr 64 KiB。报错不持久化原始流。校验 worker 限时 15 秒，取消给已收到 EOF 的进程 100 ms 宽限，然后终止整个任务对象。根进程异常或退出后仍有后代均不得报告成功。进程退出取证失败时返回错误，底层另有关闭句柄兜底。
- 每次阶段转换和取消均同步更新私有 jobs.v1，临时文件同步后替换。损坏或无法持久化时停止准入。摘要用于检错，目录必须受信。最多保留 256 次尝试，达到上限拒收，避免淘汰身份后执行旧请求。正式集成需持久去重和归档策略。重开只把未证实的运行及排队项置 interrupted，发布中断置 recovery，由持有实际写权的一方核查。无自动续跑、孤儿 PID 猜测、跨宿主重连或断电一致性保证。
