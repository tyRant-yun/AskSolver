# Windows SQLite 存储原型

仅供本地离线实验。模块为 `asksolver.local/storage`，目标 Windows amd64，Go 1.24 语言级别。只用标准库和系统目录的 `winsqlite3.dll`。不修改正式工作区，不注册产品 HTTP、MCP 或 AI 工具。TS 服务继续独占生产写权。

## 运行

在此目录使用已就绪的 Go，设置 GOCACHE、GOPATH 和 TEMP 指向实验专属目录。检查程序只创建临时工作区，正常退出清理，子进程重新打开同一个工作区。它生成确定性合成文件，不需要真实档案或训练。

~~~powershell
$env:GOWORK=(Resolve-Path ../go.work).Path
$env:GOTOOLCHAIN="local"
$env:GOPROXY="off"
$env:CGO_ENABLED="0"
go test -count=1 -timeout 30s .
go run ./cmd/storagecheck -mib 256
~~~

读取输出中的进程工作集、累计读取字节、重开和首查。首次读取选择最后一个 256 KiB 页，逐字节对照独立生成的预期内容。OS 文件缓存没有清空。计时不包含预生成摘要，不代表求解速度。

## 不可变 CPU Policy 文件

开发工作区只使用新建的 SQLite schema_version 2。既有合成档 API 保留，两类文件独立。真实文件直接保存原始字节，大小限制 1 字节至 4 GiB，存储层不解释归档协议。

1. 本地宿主以 `p, err := s.Policies(readerSHA256, verifier)` 注入可信的 `PolicyVerifier`。从受信的作业回执构造 `PolicySpec`，绑定 workspaceId、jobId、attempt、文件长度和整档 SHA-256，以及输入、生成引擎、归档清单、gameId、冻结来源、物理策略摘要和节点数。生成引擎摘要和当前 reader 组件清单摘要分开记。不要接受前端提供的回执、验证器、路径或验证标志。
2. `p.Stage(ctx, spec, src)` 先登记 writing 和随机票据，创建同目录独占临时文件，记下卷和文件 ID 后才开始写。即使出错也保留已分配的 PolicyRef。成功刷盘后只到 unverified。同一工作区最多四个并行文件变更，每个作业同时一个，超过返回 ErrBusy。相同作业下一次尝试须递增，先处理前一次未决文件。取消和重试均携带原始 PolicyRef。输入的 Close 须可解除阻塞，普通 Reader 须自行限制单次 Read。
3. `p.Verify(ctx, ref)` 持有拒绝写入和删除的读句柄，先核整档摘要。验证器收到临时路径及预期清单摘要，须用固定 reader 打开并完整验证，返回独立观测的来源和明确成功结果。逐项相符才持久化 verified 回执。验证器须遵守 context，限制子进程和输出。验证失败不能把 unverified 文件发布。
4. `p.Publish(ctx, ref)` 检查回执和 reader 身份，重算文件摘要，同卷非覆盖移动，最后短事务提交 published。仅文件名出现时不可见。若移动后中断，凭原 verified 票据重试 Publish。宿主应将发布期间的取消视作结果待核实，先查持久记录，不自动创建新尝试。
5. 保存完整 spec，重开通过 `p.Find(ctx, spec)` 精确查已发布回执。旧尝试不会指向新结果。`p.WithFile(ctx, receipt.PolicyRef, use)` 在只读句柄保护下把路径临时借给受信的本机 reader，回调结束前须关闭 reader，路径不出宿主。定位时只查回执、文件 ID、长度及 Windows 写入和更改时间，避免启动时扫描文件。此检查依赖受控本地目录，不能发现所有介质损坏，要求完整复核时应调用权威 reader 的 verify。
6. 重开从空游标调用 `p.Pending(ctx, afterTicket, limit)`，每批 1–100 项。writing 用 `p.Offset(ctx, ref)` 取实际长度，从同一来源的该偏移调用 `p.Resume(ctx, ref, offset, tail)`，已足长时传空流。偏移只表示进度。unverified 从 Verify 继续，verified 从 Publish 继续。放弃时调用 `p.Discard(ctx, ref)`，保留尝试号以拒绝旧写入。移动后的终档、身份未确认或被替换的文件不会自动删除。若恰在创建临时文件后、登记文件 ID 前退出，需要人工隔离空文件。
7. `s.Backup(ctx, newDir)` 只复制快照内已发布的 Policy 并在复制期间核对摘要，重新绑定副本文件身份。尚未发布的尝试在副本中标为 discarded，原目录仍可恢复。上传、全档摘要与验证器执行期间不占用数据库访问锁。并发合成档操作或另一个备份会立即返回 ErrBusy。

### 可选的真实 reader 对照

[集成测试](policy_w1_windows_test.go) 使用隔离的公开 W1 夹具和固定 CPU reader。目录下须有经校验的 compact 组件清单 `manifest.json`、对应 `python/` 和 `solver/`，以及 `river/`、`turn/`、`flop/` 各自的 `policy.rls`、`policy.json`、`queries.json`。设 `AS_POLICY_FIXTURES` 为该可信副本的绝对路径。不要指向上传目录或已安装的应用。缺少夹具时不启用此标签。

~~~powershell
go test -count=1 -tags policyintegration -run '^Test(W1|ReaderRejectsDamage)

- 由可信宿主在私有本地目录调用 `Create(ctx, newDir, workspaceID)`。只接受新建目录。`Open(ctx, dir, workspaceID)` 要求本模块标记、数据库版本与工作区身份一致。应用层使用 Windows 零共享打开的所有者文件，SQLite 使用 WAL、FULL、80 ms 忙等待和每 512 页一次自动检查点。元数据访问串行。用户输入不应直接决定路径，调用方负责父目录 ACL 和会话授权。
- `Commit(ctx, workspaceID, requestID, expectedRevision, payloadHash, changes)` 中的 changes 是 [HU 行动线文件](testdata/hu.json) 的完整 UTF-8 原始字节。payloadHash 为 `storage.Digest(changes)`，与 TS 对原始字符串计算 SHA-256 一致。不要传 TS 规范化对象摘要。每个工作区只有一条当前线。支持六个累计到达范围、槽位、尺度字符串、锚点、可选参考文字。严格校验物理组合和父子容量。输入限 1 MiB，未接入 profiles、六人桌与其他格式，携带不支持字段直接拒绝。未做尺度求解合法性判断。
- 一个 BEGIN IMMEDIATE 事务写行、版本、回执和 outbox。相同请求 ID、原预期版本及相同载荷重试会返回原始成功回执。改用相同 ID 写其他内容返回 ErrReplay，其他请求旧版本返回 ErrConflict。新请求若传入错误摘要返回 ErrInvalid。成功回执沿用 riverline-analysis/1 信封，data.payloadHash 为原型字段。事件仍在本地表内，未接发送和保留策略。`ReadSnapshot(ctx, workspaceID)` 在一次查询中读取版本与行动线，核对摘要和结构。
- `Stage(ctx, manifest, src)` 返回随机 ticket。合成档文件体为 `manifest.SyntheticHeader()` 后接至少一个字节，最大 4 GiB。可信调用方提供完整文件 SHA-256、长度、输入与引擎 SHA-256。先登记 writing，再独占创建同目录暂存文件，记录卷与文件 ID，逐页校验、刷盘，记录 ready 和每页摘要。取消会关闭实现 io.ReadCloser 的输入，请确保其 Close 可并发解除 Read。普通 io.Reader 的单次读取需由调用方自行限时。
- `Publish(ctx, ticket, manifest)` 复查绑定、字节和目录内身份，同卷非覆盖移动到摘要文件名后，短事务标记 published。只在显式发布、恢复或备份时遍历文件。重开无需扫描档案。`FindPublished(ctx, manifest)` 按完整身份定位并检查文件 ID 与长度。`ReadPage(ctx, ticket, manifest, index)` 按零基分页并核对返回页摘要，最多两个并发读取，不缓存整档。读者只确认被访问的页。摘要、格式和来源相符不能证明求解质量。
- `Pending(ctx, afterTicket, limit)` 每批 1–100 项。文件操作结束后从空游标启动。writing 调用 `Discard` 后重新暂存，ready 携带原清单重试 Publish，即使文件已经移动。身份未知、被替换或出现外部硬链接时不删除，需隔离调查。缺失已发布档会在按需定位或读取时返回错误。单个文件操作占用独立队列，繁忙时 Close 返回 ErrBusy，宿主需取消并等待操作结束再关闭。
- `Backup(ctx, newDir)` 拒绝未决合成档和已存在的目标。使用 VACUUM INTO 获取 SQLite 一致副本，再复制并校验已发布文件、更新副本文件身份。完成前没有可供 Open 的标记。失败副本留在指定新目录供诊断。仅适用于支持 VACUUM INTO 的系统版本。备份和恢复是显式后台工作，不应放到 UI 线程。

存储层没有跨平台适配、内置策略解码、恶意同权限进程防护、物理掉电验证、后台自动修复、历史版本迁移或生产写权切换。不要把数据库副本单独当作工作区备份。
 -v .
~~~

测试适配器启动真实 `study.policy_view`，检查 meta 和 verify，重开后对照两席根节点 range。值仍为 deferred，归档验证不代表质量达标。常规单元测试使用模拟验证器测并发、取消和故障。产品宿主尚未接入该适配器。

## 范围行动线与合成档 API

- 由可信宿主在私有本地目录调用 `Create(ctx, newDir, workspaceID)`。只接受新建目录。`Open(ctx, dir, workspaceID)` 要求本模块标记、数据库版本与工作区身份一致。应用层使用 Windows 零共享打开的所有者文件，SQLite 使用 WAL、FULL、80 ms 忙等待和每 512 页一次自动检查点。元数据访问串行。用户输入不应直接决定路径，调用方负责父目录 ACL 和会话授权。
- `Commit(ctx, workspaceID, requestID, expectedRevision, payloadHash, changes)` 中的 changes 是 [HU 行动线文件](testdata/hu.json) 的完整 UTF-8 原始字节。payloadHash 为 `storage.Digest(changes)`，与 TS 对原始字符串计算 SHA-256 一致。不要传 TS 规范化对象摘要。每个工作区只有一条当前线。支持六个累计到达范围、槽位、尺度字符串、锚点、可选参考文字。严格校验物理组合和父子容量。输入限 1 MiB，未接入 profiles、六人桌与其他格式，携带不支持字段直接拒绝。未做尺度求解合法性判断。
- 一个 BEGIN IMMEDIATE 事务写行、版本、回执和 outbox。相同请求 ID、原预期版本及相同载荷重试会返回原始成功回执。改用相同 ID 写其他内容返回 ErrReplay，其他请求旧版本返回 ErrConflict。新请求若传入错误摘要返回 ErrInvalid。成功回执沿用 riverline-analysis/1 信封，data.payloadHash 为原型字段。事件仍在本地表内，未接发送和保留策略。`ReadSnapshot(ctx, workspaceID)` 在一次查询中读取版本与行动线，核对摘要和结构。
- `Stage(ctx, manifest, src)` 返回随机 ticket。合成档文件体为 `manifest.SyntheticHeader()` 后接至少一个字节，最大 4 GiB。可信调用方提供完整文件 SHA-256、长度、输入与引擎 SHA-256。先登记 writing，再独占创建同目录暂存文件，记录卷与文件 ID，逐页校验、刷盘，记录 ready 和每页摘要。取消会关闭实现 io.ReadCloser 的输入，请确保其 Close 可并发解除 Read。普通 io.Reader 的单次读取需由调用方自行限时。
- `Publish(ctx, ticket, manifest)` 复查绑定、字节和目录内身份，同卷非覆盖移动到摘要文件名后，短事务标记 published。只在显式发布、恢复或备份时遍历文件。重开无需扫描档案。`FindPublished(ctx, manifest)` 按完整身份定位并检查文件 ID 与长度。`ReadPage(ctx, ticket, manifest, index)` 按零基分页并核对返回页摘要，最多两个并发读取，不缓存整档。读者只确认被访问的页。摘要、格式和来源相符不能证明求解质量。
- `Pending(ctx, afterTicket, limit)` 每批 1–100 项。文件操作结束后从空游标启动。writing 调用 `Discard` 后重新暂存，ready 携带原清单重试 Publish，即使文件已经移动。身份未知、被替换或出现外部硬链接时不删除，需隔离调查。缺失已发布档会在按需定位或读取时返回错误。单个文件操作占用独立队列，繁忙时 Close 返回 ErrBusy，宿主需取消并等待操作结束再关闭。
- `Backup(ctx, newDir)` 拒绝未决文件和已存在的目标。使用 VACUUM INTO 获取 SQLite 一致副本，再复制并校验已发布文件、更新副本文件身份。完成前没有可供 Open 的标记。失败副本留在指定新目录供诊断。仅适用于支持 VACUUM INTO 的系统版本。备份和恢复是显式后台工作，不应放到 UI 线程。

没有跨平台适配、真实策略解码、恶意同权限进程防护、物理掉电验证、后台自动修复、历史版本迁移或生产写权切换。不要把数据库副本单独当作工作区备份。
