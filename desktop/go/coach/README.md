# 教练流式组件

独立 Go 1.24 模块 `asksolver.local/coach`。当前只实现策略面板、决策席和一手明确的物理组合。运行入口为 [Session.Run](session.go)，本地脚本服务入口为 [TestJourney](session_test.go)。组件不注册生产路由、不加载用户数据、不保存检查点、不管理持久作业。

## 宿主接入

1. 每个已认证前台会话持有一个 `Session`。宿主用现有 TS 合同解析 `start-turn`，检查版本和会话，将本机 `view.current` 的有效 `HarnessNodeIdentity`、物理组合、视图 revision、授权范围摘要和新 UUID 填入 [Turn](evidence.go)。这些字段不能来自模型。仅明确授权同一手 EV **和** EQ 时打开 `RequireValues`。EQ-only、换街对照、非行动席及作业操作继续留在已有实现。
2. 将 `request.Context()` 和独立的 `http.ResponseWriter` 传给 `Session.Run`。宿主传入的 `Ports.Allowed` 每次检查当前授权、会话和视图版本。切换手牌、席位、节点、档案或权限前调用 `Invalidate()`，即使立即切回原选择。显式停止调用 `Cancel(turn, attempt)`。没有任何作业取消接口。宿主必须先按会话路由停止请求，不得在记录断开时取消持久作业。
3. `Next` 每次使用传入的 context 创建一次供应方请求，首轮 replies 为空，后续轮拿到经核验的只读工具结果，按 CallID 关联。宿主管理供应方消息历史、输出额度、脱敏和传输安全，必须禁用自动重试。SSE Chat 要求终止原因和 `[DONE]`，Responses 使用 `response.completed` 中的规范结果。只预览公开文本，不转发私有推理。当前没有实现要求回传私有推理项的供应方适配器。
4. `Read` 在同一授权下原子复核版本和权限，仅允许 [query](evidence.go) 的 `node.inspect`、`combo.inspect`。用传入的 Input 调用本机只读服务，成功时返回既有 `runtime/store.ts` 的 `canonical(data)` UTF-8 字节，不能传任意重编码的 JSON 或模型自报摘要。组件对这些字节计算回执摘要，核对节点、行动、席位、手牌、到达和求值身份，向模型仅提供受控投影。未授权或缺失值保持 null，零值保留。只要请求的 EV/EQ 未核实，就不展示模型正文。
5. 每条流先写 running attempt，随后按序写活动和累计草稿，终态 attempt 后仅写一条 done 或 error。断开连接时不能保证送达终帧。已写响应后即使 Run 返回错误，也不得再写第二份响应或自动发起模型请求。宿主按会话、turn、attempt 和视图版本核对提交资格。Report 提供终态及已核验查询，可交给现有检查点层。当前 recovery 固定为 none，恢复前必须由宿主重验权限、版本、来源和用户意图。模型讲解的正确性不由工具回执担保。

## 边界

- 每会话限制四个在途请求（含正在退出的请求），最近 32 个已接纳的 turn / attempt 防重放。跨进程和更久的幂等由宿主负责。重试要使用新 ID。
- 一轮至多 3 次模型请求、4 次本机读、150 秒。每请求输出上限 4096 token，由宿主执行。缺失的用量显示为 null，生成额度按上界预留。该值不是实际费用。
- 每请求最多 8 MiB SSE、32768 个数据事件、单事件或普通 JSON 最多 1 MiB。公开正文及工具参数按字节保守限制，最终正文不超过 16000 个 UTF-16 单元。同步逐帧 flush，累计预览保留首段，之后每新增至少 512 字节发一次。支持写入期限的 HTTP 连接每次写最多 5 秒。宿主提供的网络和本机读取必须响应 context。
- 公开合成数据对照覆盖受支持的协议子集。未做真实计费请求、浏览器、正式宿主接入、真实求解或磁盘恢复。没有更改产品的路由、构建或发布配置。

## 本地复现

在本目录运行，Go 和已存在的产品开发依赖由调用者提供。把输出、依赖缓存和临时目录放入本次独立的空目录。未设置 `AS_COACH_WIRE` 时 Go 测试不导出夹具。

```powershell
$env:GOWORK = "off"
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
node -e "const p=process.env.AS_COACH_DEPS;require(p+'/esbuild').buildSync({entryPoints:['compare.mjs'],nodePaths:[p],bundle:true,platform:'node',format:'cjs',outfile:process.env.AS_COACH_WIRE+'/compare.cjs'})"
node "$env:AS_COACH_WIRE/compare.cjs"
```

[compare.mjs](compare.mjs) 把供应方帧交给产品 `readProvider`，将 Go 的 NDJSON 按七字节分片交给原版 `askAgent`，并用产品的 `operations` 与 `hash` 复核查询和回执。模拟 fetch 只返回本地夹具。
