# AskSolver 本机 Go 开发工作区

面向 Windows amd64。正式 [v0.5.0 DesktopV1](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.5.0) 已采用 Go/Win32 原生宿主及随包 CEF；从 v0.4.0 开始独立于旧 WebView2/PolicyV1。正式安装与签名见 [DesktopV1 分发](candidate/README.md) 和 [launcher](launcher/README.md)。本目录其余 Go 后端模块仍是独立切片实验，不使用用户正式工作区；并不代表 Node 业务已整体迁移。

| 入口 | 当前边界 |
| --- | --- |
| [host](host/README.md) | [AskSolver.exe](host/native/README.md) 使用 Win32 自有窗口和随包 CEF，保留 React 与 Node。外部浏览器入口只作开发对照。 |
| [jobs](jobs/README.md) | CPU 策略档按需查询、任务身份、排队、退出回收与日志。GPU 只模拟准入。 |
| [storage](storage/README.md) | 系统 SQLite 的独占工作区、范围行动线子集和经过验证的 CPU 策略档。 |
| [coach](coach/README.md) | 供应方流转 UI 回执、只读工具和会话生命周期。W1 证据重开与脚本服务测试，未启用模型。 |

四个模块可以单独构建。host 进入正式桌面启动路径；jobs、storage 和 coach 的独立后端切片不能被当作正式业务写入者。现行正式业务仍在 Node，后续按数据域单独切换，保持一个写入者。保留 Rust 和 CUDA 计算边界。

在本目录运行 `go test -run TestRetryAndReopen .`。该用例连接 jobs 与 storage，先让第一次任务暂存后取消，再用相同任务 ID 重试，投递旧取消命令，在归档发布期再次请求取消，最后重开两个组件并按摘要核对分页读取。用例只验证这两个组件之间的协作。没有启动浏览器、训练、调用模型或读取正式存档。

接入 UI 时保留 workspaceId、jobId、attempt 与 inputSha256，取消请求必须指向用户看到的那一次尝试。不能在服务收到旧请求时按 jobId 取最新尝试。若发布结果未确认，先检查持久化记录再决定恢复，不能自动重做。任务日志有容量限制，正式接入前需要持久化的幂等回执和回收方案。

当前合成存储上限为 4 GiB，产品研究库使用自己的配额。Go 网关放行大档不代表开发包具有导入能力。接入真实策略档后仍须区分传输完成、归档校验、重开查询和求解质量。

构建可读取 CPU 策略档的桌面开发包时，向 host/native/build.ps1 同时传入 -PolicyPayload 和 -CompactSha256，来源和核对方法见 [Policy 运行时](host/README.md)。在独立副本执行 node desktop/go/host/check.mjs $App $Modules native $Samples，样本和路径采用绝对路径。
