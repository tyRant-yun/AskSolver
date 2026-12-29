# 本机任务监管器

## DesktopV1 实际接线

[产品宿主](../host/product_windows.go) 通过已校验 Node PID 和私有凭据的管道预留两个 [reader 流](reader/broker_windows_amd64.go)。策略与估值各用独立进程。Go [activity](activity) 负责任务准入与活动状态。[Node](../../../runtime/go-policy-readers.ts) 检查受管目录和完整摘要，保留研究授权、订阅、发布和双席缓存的写权。导入、发布校验、显式估值预算与河牌窗口不借用这些流。

私有协议 `asksolver-reader/3` 允许估值换档。旧读者没有前台请求、未完成的双席取值或受保护的后台根时，才可在同一读者池内把空闲连接交给紧随其后的开档。Go 请求结束原 Core 循环，等后台线程退出、缓存和文件关闭的专用回执，再传新档绑定。新读者仍须收到 Core 的全新就绪帧。取消换档、超时、帧失配、压力回收与退出均有关闭路径。已派发的请求不自动重放。

Node 仍接受 `/1` 和 `/2` 读者，这两版没有估值交接。回退时一起重建旧宿主和业务包，保留原研究库。可在本目录运行 `go test ./reader`，在产品根运行 `node --import tsx --test tests/solver/desktop-readers.test.ts tests/solver/policy-value-cache.test.ts`。再用隔离宿主连续打开不同策略档，分开核对策略、权益、EV 与重开后的命中情况。

### 排查策略档的 EV/EQ 读取失败

在正常的 Compact 工作区，[Node 诊断](../../../runtime/analysis/policy-read-diagnostics.ts)在数据目录写入 `last-policy-failure.json`。DesktopV1 默认目录为 `%LOCALAPPDATA%\AskSolver\DesktopV1\data`。优先核对时间、通道和原因。根作业用 `root`，研究页的 `equity=1`、`values=1` 分别用 `equity`、`values`。每次运行每个通道只保留首次可识别故障，成功重试不会覆盖。下次启动后出现新故障时才替换整份记录。主动取消不写入，工作区不可写时可能没有新记录。

- `scheduler` 记录桌面准入所需和可用的额度。`limit` 给出原生读者返回的阶段、单位、所需和上限。`physicalFreeBytesAtReport` 是记录时的物理可用内存，不能用它反推准入时的提交余量。主机余量恢复后可重试。固定工作区限制不会因重试而上调。
- 根作业运行或暂停时失去读者，保留最后确认的作业号和进度，报告 `error / VALUE_READ_FAILED`。先确认组件与原档仍可用，再显式开始根估值。`status` 或 `resume` 不会重建丢失的作业。估值使用原档策略，无需重算策略。
- 同一订阅更换作业号或估值结果与已确认身份冲突时，丢弃该读者，拒绝将冲突结果写入双席缓存。正常缓存命中仍需核对档案代次、当前本机密钥和完整记录。每工作区仅对 EQ、EV 各保留一份不超过 1 MiB 原文的已验双席结果供快速读取，压力回收时清除。

## 独立实验

独立模块 `asksolver.local/jobs`，Go 1.24 语言级别，标准库。当前验证平台为 Windows amd64。供单个 Go 宿主中的多个工作区共用，未注册路由、未改正式写权或发行载荷。测试只模拟 GPU。真实适配支持隔离副本的 Compact CPU Full 校验，以及 CPU 原生策略档的只读决策节点查询。

## 运行

在本目录用已有的本机 Go 工具链运行。构建缓存与临时文件应置于本次实验的独立路径。

```powershell
$env:GOWORK='auto'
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


## CPU 策略档只读会话

`OpenPolicy(ctx, root, archive, source, budgetBytes)` 打开一份已认证的独立策略档副本。宿主提供绝对路径和可信载荷，仅限已验证的 Windows amd64 Compact CPU 读取器。调用前核对发行 manifest 和每个运行时文件。禁止将浏览器传入的可执行文件或路径交给该接口。将每个活跃研究视图的会话交给唯一所有者，视图关闭时调用 Close 并处理错误。宿主负责全局会话数和资源准入，建议本阶段一次打开一档。

- `PolicySource.Identity` 绑定 workspaceId、UUID jobId、attempt 和冻结源 inputSha256。另需整档 FileSHA256、清单 ManifestSHA256、策略 PhysicalPolicySHA256、GameID 和经独立核对的当前 EvaluatorSHA256。读取器版本与保存时可以不同。当前求值器身份由 policy_views.evaluator_identity 的六个 Python 文件和原生 DLL 决定。文件句柄在会话期间拒绝写入和替换，开档做一次完整文件哈希。可信路径与父目录由宿主管理。
- 查询不会进入求解队列或写入作业日志，不生成 saved 回执。Strategy 通过独立策略读取器返回双席范围、节点频率、行动席逐手策略。非行动席策略为 null，EV/EQ 等待按需调用 Values 后才返回。EV 与行动 EV 单位为 bb，EQ 是比例。仅投影 decision 节点，路径为最多 24 步的物理动作索引和公共牌，根为非空指针的空数组。手牌使用读取器的四字符物理组合顺序。阻断及零质量不补零。
- 每个 Selection 携带同一完整 Identity、ManifestSHA256、单调递增的 Revision、Path、Seat、Hand。Select 返回不可转移给后续选择的 Cursor。重复读取用该 Cursor，用户切换时提高 Revision 并先 Select。迟到的 Cancel 仅能取消原 Cursor。已发送的 JSONL 消息按序读完再释放该次订阅，等待中的请求可被 context 取消。宿主投递到 UI 时仍需在同一串行循环核对 Current 和完整选择身份，防止已返回的旧消息延迟绘制。
- 独立策略流和按需启动的 hybrid 流复用同档读取器。仅在策略可见后允许 Values，双席订阅同一物理任务，分别核对节点、座位、来源、求值器和就绪状态。显式预算为 1 至 268435456 字节，只约束 Core 求值工作预算。每条回复上限 4 MiB，控制帧 5 秒超时，求值轮询约 30 秒上限。预算拒绝不返回部分数值。进程故障由宿主关闭并按新尝试重开，不自动重发。正常关停先 EOF，超期由 Job Object 兜底。

宿主已有会话时的最小异步用法如下。示例由宿主提供 publish 回调，将结果投递到串行 UI 循环，回调必须再次核对选择。关闭时回收会话，不使用裸 jobId 取消。

```go
cursor, err := session.Select(jobs.Selection{
    Identity: source.Identity, ManifestSHA256: source.ManifestSHA256,
    Revision: revision, Path: []any{0, 0, "2c"}, Seat: 1, Hand: "9hTd",
})
if err != nil { return err }
go func() {
    strategy, err := cursor.Strategy(ctx)
    if cursor.Current() { publish(cursor, strategy, err) }
    if err != nil || !needValues || !cursor.Current() { return }
    values, err := cursor.Values(ctx)
    if cursor.Current() { publish(cursor, values, err) }
}()
```

用 `AS_JOBS_POLICY_ROOT` 指向独立的 `compact/`、`turn/`、`flop/` 的共同父目录。后两者只含 W1 的 policy.rls、policy.json 和 queries.json，复现脚本在本机 AS-C11 证据目录。运行 `go test -v -count=1 -run '^TestPolicy' .`。固定 W1 参考和本轮 Compact 两个求值器摘要，双席节点及逐手投影与公开参考精确对照。未设置环境变量时跳过。
