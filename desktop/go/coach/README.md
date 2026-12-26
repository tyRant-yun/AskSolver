# 教练流式组件

独立 Go 1.24 模块 `asksolver.local/coach`。当前只实现策略面板、决策席和一手明确的物理组合。[Adapter](adapter.go) 提供公开策略档的检查点和重开入口，底层 [Session.Run](session.go) 仍可单独处理无持久化的请求。组件不注册生产路由，不写工作区、策略档或笔记，不管理持久作业。

## 在宿主上重开策略档

每个前台会话使用一个 `Adapter{Journal: store}`。适配器只支持 `policy-lossless-1` 的当前决策席、实体手牌和策略面板。宿主为每次调用重新取得可信 `StudyTurn` 和 `Ports`，并在 Allowed 里检查当前工作区、视图版本和权限。Read 在读取时再次检查，视图变化时调用 **Adapter.Invalidate**。不能从模型参数或旧对话重建当前授权。

- 首问使用 `Adapter.Run(ctx, w, turn, ports)`。除下文的 Turn 字段外，还要提供工作区 ID、策略文件 SHA-256、已认证求值器 SHA-256、面板、实际选择以及宿主计算的意图摘要。意图包含问题、必要假设和提供方配置身份，不包含凭据。文件摘要与 Identity.studyId 所指的 manifest 摘要分别核验。即使只读策略也要用已安装求值器的可信标识，不能通过求值来探测标识。
- 重开时，宿主以原 attempt 为 ParentAttempt，使用新视图版本和新 turn、attempt 调用 `Adapter.Reopen(ctx, turn, ports)`。返回的 Reply 只包含重新读取的策略和来源，Next 可以为空。不会触发 EV、EQ、供应方请求或消费续问机会。已完成的回答只可这样查阅。任何展示都要按当前 revision 再核对。
- 用户确实点了继续，且终态带有 `explicit-continue` 时，宿主才以相同绑定及 ParentAttempt 调用 `Adapter.Run`。原子占用父尝试后重新读取这手牌，缺值、错源或撤权直接停止。第一个 Next 接收一条 CallID 为空的 Reply，作为本轮核验上下文发送，不能冒充原供应方工具响应。只允许一次生成，不追加工具。停止、断线或进程崩溃均不退还已占用的请求标识。用量未知时不自动重付。
- Journal 只需要 `Create` 和 `Load`。开发时可用已存在且受保护的独立目录，调用 `os.OpenRoot` 并传入 `Directory{Root: root}`，由宿主负责关闭。Create 要求跨进程独占且落盘后返回，冲突时返回 ErrBusy。检查点有效期 24 小时，只有输入绑定摘要、截止时间和是否允许续问。摘要用于发现错配和损坏，不能代替目录访问控制。不保留问题原文、回执内容、物理牌或数值。该记录不替代 TS 笔记及其检查点，不提供历史列表。宿主保留原尝试定位符，负责过期清理和容量限制，避免在旧请求仍可提交时回收防重记录。检查 Report.CheckpointError，保存失败不能展示可续问。
- 文件版仅供本机跨进程演练。多条独占记录不是单个事务，中断可能保守占用一次机会。主线接入时由宿主实现自己的 Journal 及回收策略。已消耗的父尝试禁止再次续付，策略仍可复核。

## 底层流式接入

1. 每个已认证前台会话持有一个 `Session`。宿主用现有 TS 合同解析 `start-turn`，检查版本和会话，将本机 `view.current` 的有效 `HarnessNodeIdentity`、物理组合、视图 revision、授权范围摘要和新 UUID 填入 [Turn](evidence.go)。这些字段不能来自模型。仅明确授权同一手 EV **和** EQ 时打开 `RequireValues`。EQ-only、换街对照、非行动席及作业操作继续留在已有实现。
2. 将 `request.Context()` 和独立的 `http.ResponseWriter` 传给 `Session.Run`。宿主传入的 `Ports.Allowed` 每次检查当前授权、会话和视图版本。切换手牌、席位、节点、档案或权限前调用 `Invalidate()`，即使立即切回原选择。显式停止调用 `Cancel(turn, attempt)`。没有任何作业取消接口。宿主必须先按会话路由停止请求，不得在记录断开时取消持久作业。
3. `Next` 每次使用传入的 context 创建一次供应方请求，首轮 replies 为空，后续轮拿到经核验的只读工具结果，按 CallID 关联。宿主管理供应方消息历史、输出额度、脱敏和传输安全，必须禁用自动重试。SSE Chat 要求终止原因和 `[DONE]`，Responses 使用 `response.completed` 中的规范结果。只预览公开文本，不转发私有推理。当前没有实现要求回传私有推理项的供应方适配器。
4. `Read` 在同一授权下原子复核版本和权限，仅允许 [query](evidence.go) 的 `node.inspect`、`combo.inspect`。用传入的 Input 调用本机只读服务，成功时返回既有 `runtime/store.ts` 的 `canonical(data)` UTF-8 字节，不能传任意重编码的 JSON 或模型自报摘要。组件对这些字节计算回执摘要，核对节点、行动、席位、手牌、到达和求值身份，向模型仅提供受控投影。未授权或缺失值保持 null，零值保留。只要请求的 EV/EQ 未核实，就不展示模型正文。
5. 每条流先写 running attempt，随后按序写活动和累计草稿，终态 attempt 后仅写一条 done 或 error。断开连接时不能保证送达终帧。已写响应后即使 Run 返回错误，也不得再写第二份响应或自动发起模型请求。宿主按会话、turn、attempt 和视图版本核对提交资格。Report 提供终态及已核验查询，可交给现有检查点层。单独调用 Session.Run 时 recovery 固定为 none，恢复前必须由宿主重验权限、版本、来源和用户意图。模型讲解的正确性不由工具回执担保。

## 边界

- 每会话限制四个在途请求（含正在退出的请求），最近 32 个已接纳的 turn / attempt 防重放。跨进程幂等由上层 Adapter 和宿主的 Journal 负责。重试要使用新 ID。
- 一轮至多 3 次模型请求、4 次本机读、150 秒。每请求输出上限 4096 token，由宿主执行。缺失的用量显示为 null，生成额度按上界预留。该值不是实际费用。
- 每请求最多 8 MiB SSE、32768 个数据事件、单事件或普通 JSON 最多 1 MiB。公开正文及工具参数按字节保守限制，最终正文不超过 16000 个 UTF-16 单元。同步逐帧 flush，累计预览保留首段，之后每新增至少 512 字节发一次。支持写入期限的 HTTP 连接每次写最多 5 秒。宿主提供的网络和本机读取必须响应 context。
- 公开合成数据对照覆盖受支持的协议子集。未做真实计费请求、浏览器、正式宿主接入、训练或正式工作区磁盘恢复。没有更改产品的路由、构建或发布配置。

## 本地复现

在本目录运行，Go 和已存在的产品开发依赖由调用者提供。把输出、依赖缓存和临时目录放入本次独立的空目录。未设置 `AS_COACH_WIRE` 时 Go 测试不导出夹具。

```powershell
$env:GOWORK = (Resolve-Path ../go.work).Path
$env:GOPROXY = "off"
$env:GOTOOLCHAIN = "local"
$base = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
$env:GOCACHE = Join-Path $base "cache"
$env:GOMODCACHE = Join-Path $base "mod"
$env:AS_COACH_WIRE = Join-Path $base "wire"
New-Item -Type Directory -Path $env:AS_COACH_WIRE | Out-Null
go test -count=1 -timeout=30s -v .
```

产品工作树已有 node_modules 时可运行 `node --import tsx compare.mjs`。独立树无依赖时，让 `AS_COACH_DEPS` 指向已存在的产品 node_modules，使用其中的 esbuild，仅将对照入口打包到输出目录。

```powershell
node -e "const p=process.env.AS_COACH_DEPS;require(p+'/esbuild').buildSync({entryPoints:['compare.mjs'],nodePaths:[p],jsx:'automatic',bundle:true,platform:'node',format:'cjs',outfile:process.env.AS_COACH_WIRE+'/compare.cjs'})"
node "$env:AS_COACH_WIRE/compare.cjs"
```

[compare.mjs](compare.mjs) 把供应方帧交给产品 `readProvider`，将 Go 的 NDJSON 按七字节分片交给原版 `askAgent`，并用产品的 `operations` 与 `hash` 复核查询和回执。模拟 fetch 只返回本地夹具。


## W1 最小对照

[testdata/w1-river.json](testdata/w1-river.json) 是公开 CPU 河牌档的裁剪录制。路径 `[0]`，IP `QcAc`，牌面 `Jh 9d 2d 3c 4d`。保留策略、固定策略求值、求值器、行动及身份，移除了其他业务字段。裁剪回执按其自身规范字节计算摘要，不冒用完整回执的摘要。实际 EQ 为零，过牌 EV 为 `-1.4210854397564648e-16` bb。另用 `1e-7` bb 合成差额测试已有 AgentEvidence 的解释边界，不将其写入原档或回执。

沿用上面的隔离变量，保持 AS_COACH_W1 未设置，执行以下步骤。若已执行全部 Go 测试可直接使用其夹具。运行 compare.mjs 时使用上述打包命令或已存在的 tsx。

```powershell
go test -count=1 -timeout=30s -v -run '^TestPolicy(Reopen|Boundaries)$' .
node "$env:AS_COACH_WIRE/compare.cjs" --policy
```

另可将 AS_COACH_W1 指向含 `river0.json`、`river1.json` 和 `flop0.json` 的公开完整录制目录。这些文件按 Product 的 canonical 格式包含 archive、focus、identity、strategy、values。两份 river 分别由关闭前、独立重开后的 TS 业务服务读取。Go 子进程回放这些响应，不启动求解器。compare.mjs 在内存中运行 askAgent 和原版 React 证据卡，不使用浏览器。
