# Windows SQLite 存储原型

仅供本地离线实验。模块为 `asksolver.local/storage`，目标 Windows amd64，Go 1.24 语言级别。只用标准库和系统目录的 `winsqlite3.dll`。不修改正式工作区，不注册产品 HTTP、MCP 或 AI 工具。TS 服务继续独占生产写权。

## 运行

在此目录使用已就绪的 Go，设置 GOCACHE、GOPATH 和 TEMP 指向实验专属目录。检查程序只创建临时工作区，正常退出清理，子进程重新打开同一个工作区。它生成确定性合成文件，不需要真实档案或训练。

~~~powershell
$env:GOWORK="off"
$env:GOTOOLCHAIN="local"
$env:GOPROXY="off"
$env:CGO_ENABLED="0"
go test -count=1 -timeout 30s .
go run ./cmd/storagecheck -mib 256
~~~

读取输出中的进程工作集、累计读取字节、重开和首查。首次读取选择最后一个 256 KiB 页，逐字节对照独立生成的预期内容。OS 文件缓存没有清空。计时不包含预生成摘要，不代表求解速度。

## 宿主接入边界

- 由可信宿主在私有本地目录调用 `Create(ctx, newDir, workspaceID)`。只接受新建目录。`Open(ctx, dir, workspaceID)` 要求本模块标记、数据库版本与工作区身份一致。应用层使用 Windows 零共享打开的所有者文件，SQLite 使用 WAL、FULL、80 ms 忙等待和每 512 页一次自动检查点。元数据访问串行。用户输入不应直接决定路径，调用方负责父目录 ACL 和会话授权。
- `Commit(ctx, workspaceID, requestID, expectedRevision, payloadHash, changes)` 中的 changes 是 [HU 行动线文件](testdata/hu.json) 的完整 UTF-8 原始字节。payloadHash 为 `storage.Digest(changes)`，与 TS 对原始字符串计算 SHA-256 一致。不要传 TS 规范化对象摘要。每个工作区只有一条当前线。支持六个累计到达范围、槽位、尺度字符串、锚点、可选参考文字。严格校验物理组合和父子容量。输入限 1 MiB，未接入 profiles、六人桌与其他格式，携带不支持字段直接拒绝。未做尺度求解合法性判断。
- 一个 BEGIN IMMEDIATE 事务写行、版本、回执和 outbox。相同请求 ID、原预期版本及相同载荷重试会返回原始成功回执。改用相同 ID 写其他内容返回 ErrReplay，其他请求旧版本返回 ErrConflict。新请求若传入错误摘要返回 ErrInvalid。成功回执沿用 riverline-analysis/1 信封，data.payloadHash 为原型字段。事件仍在本地表内，未接发送和保留策略。`ReadSnapshot(ctx, workspaceID)` 在一次查询中读取版本与行动线，核对摘要和结构。
- `Stage(ctx, manifest, src)` 返回随机 ticket。合成档文件体为 `manifest.SyntheticHeader()` 后接至少一个字节，最大 4 GiB。可信调用方提供完整文件 SHA-256、长度、输入与引擎 SHA-256。先登记 writing，再独占创建同目录暂存文件，记录卷与文件 ID，逐页校验、刷盘，记录 ready 和每页摘要。取消会关闭实现 io.ReadCloser 的输入，请确保其 Close 可并发解除 Read。普通 io.Reader 的单次读取需由调用方自行限时。
- `Publish(ctx, ticket, manifest)` 复查绑定、字节和目录内身份，同卷非覆盖移动到摘要文件名后，短事务标记 published。只在显式发布、恢复或备份时遍历文件。重开无需扫描档案。`FindPublished(ctx, manifest)` 按完整身份定位并检查文件 ID 与长度。`ReadPage(ctx, ticket, manifest, index)` 按零基分页并核对返回页摘要，最多两个并发读取，不缓存整档。读者只确认被访问的页。摘要、格式和来源相符不能证明求解质量。
- `Pending(ctx, afterTicket, limit)` 每批 1–100 项。文件操作结束后从空游标启动。writing 调用 `Discard` 后重新暂存，ready 携带原清单重试 Publish，即使文件已经移动。身份未知、被替换或出现外部硬链接时不删除，需隔离调查。缺失已发布档会在按需定位或读取时返回错误。单个文件操作占用独立队列，繁忙时 Close 返回 ErrBusy，宿主需取消并等待操作结束再关闭。
- `Backup(ctx, newDir)` 拒绝未决文件和已存在的目标。使用 VACUUM INTO 获取 SQLite 一致副本，再复制并校验已发布文件、更新副本文件身份。完成前没有可供 Open 的标记。失败副本留在指定新目录供诊断。仅适用于支持 VACUUM INTO 的系统版本。备份和恢复是显式后台工作，不应放到 UI 线程。

没有跨平台适配、真实策略解码、恶意同权限进程防护、物理掉电验证、后台自动修复、历史版本迁移或生产写权切换。不要把数据库副本单独当作工作区备份。
