# Windows Go 开发宿主

只在独立目录使用公开合成数据。这个本机构建用于接入验证，不注册系统应用、文件关联或更新通道，不迁移生产数据。产品默认入口不变。

## 构建和打开

使用 Windows amd64、PowerShell 7、现成 Go 工具链（模块语言级别 1.24，实测工具链 1.27.5）、Node 24、产品对应的已有 node_modules，以及 Program Files 中的 Chrome 或 Edge。构建不安装依赖。用单独的 pwsh 进程运行，避免影响当前终端的环境变量。

```powershell
pwsh -NoProfile -File desktop/go/host/build.ps1 -Go $GoExe -Modules $Modules -Output $FreshDir
& "$FreshDir/Run.cmd"
```

路径用绝对路径。第二行也可直接双击 Run.cmd。默认优先 Chrome，可附加 -browser=edge 或 -browser=chrome。缺少选定浏览器时会在打开数据目录之前提示，启动脚本保留错误信息。没有 WebView2 依赖。用户策略禁止浏览器启动时本版没有离线 Chromium 后备。

- 构建使用工作树的源码，Vite 输入采用当前 Git 跟踪的 UI 文件，在 build/ 下的独立镜像复用现有依赖。新增 UI 文件需先纳入 Git。缓存和生成物留在忽略目录。dist/build.json 保留真实的源码身份与 dirty 状态。
- 默认打开 /play，可转到 /solver/real。Node 是 dev-workspace 内唯一业务写者，Go 持有排它标记锁，同时打开第二个实例会提示返回现有窗口。关闭后再次运行同一目录的程序即可读回研究。独立临时 profile 只服务当前浏览器，端口和页面偏好跨次可能变化。
- 仅开放应用内研究。未打包 native、Compact、Resident、策略读者或训练能力。档案导入明确返回 503，未启用外部 MCP、公告、付费模型或更新分发。Node 的 fetch 在此入口拒绝外部调用。不能将这一限制当作操作系统网络沙箱。这个目录未整理发行许可、签名与安装材料，不能分发。

## 访问和退出

1. Go 只监听 127.0.0.1:0。浏览器使用独立 profile，通过片段中的一次票据在同源 POST 兑换标签页凭据，地址片段随即清除。普通 API 同时保留原有 TS 会话校验。不得打印启动命令行、票据、认证头或 CDP 地址。命令行片段无法防御同一账户下能检查进程或浏览器的恶意程序。
2. runtime/go-host-entry.ts 用 startRuntime 的 deferListen 模式。内侧只有随机命名管道，控制参数从 stdin 传入。Go 检查管道服务 PID，Node 每次验证独立凭据和外层 Host、Origin。NDJSON 直接转发，客户端断开沿请求 context 传播。原始档案仅 /api/compact/import 允许，必须带 Content-Length，范围 24 字节到 50 GiB。剩余配额和内容校验属于实际引擎。普通 JSON 1 MiB，策略包 8 MiB，研究笔记 13 MiB。
3. 浏览器进程结束、Ctrl+C 或页面长连接全部消失 6 秒后退出。刷新可在宽限期内重连。Go 关闭外层连接，Node 收到 stdin EOF，等待已接收的业务操作并执行原服务关闭逻辑。已断开的上传或尚未交给业务层的操作没有成功保证。等待超过 5 秒会提示，不对正在保存的服务设置盲目强杀时限。业务层若永久卡住仍需人工诊断。
4. 私有 Windows Job Object 包含宿主及其子树，强退时用于收回子进程。断电、宿主崩溃或直接关闭控制台仍可能留下临时 profile，不能替代业务事务和任务恢复。请关闭应用窗或用 Ctrl+C。长任务后续由独立作业模块持久化阶段并提供取消及恢复，未在此原型启动求解。

## 轻量验证

```powershell
# 使用本模块自己的 GOCACHE、GOPATH，GOWORK=off
Set-Location desktop/go/host
& $GoExe test -v .
node check.mjs $FreshDir $Modules window
node check-drain.mjs $FreshDir
```

check.mjs 仅用于隔离开发包，会写一条合成研究。第一次离屏，第二次指定 window 时打开独立应用窗，确认父子关系和窗口名后调用 CloseMainWindow。省略 window 时第二次仍离屏。探针使用专属 profile 和临时 CDP 端口，日常启动不开放调试端口。检查裸管道访问、未经授权会话、第二个写者、真实研究页和练习页、模型配置列表与拒绝外发时的 NDJSON，记录样本进程并核实退出。check-drain.mjs 在独立目录对 Node 已接收请求注入 EOF，再重开验证保存。它不证明浏览器断线后未上传的字节可以恢复。

## 后续替换边界

正式升级需另建产品身份、签名与数据根。将宿主、Node、前端与合同作为同一版本载荷，在工作区外验证和切换。停止新请求、完成写入、确认子树退出和释放锁后才切换版本。回退只切换已验证载荷，不删除或覆盖工作区。当前开发包每个新目录独立，不能原地覆盖更新。
