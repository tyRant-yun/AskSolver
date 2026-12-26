# AskSolver 自有窗口组件

Windows x64 本地原型。用户双击输出根的 AskSolver.exe，Go 监管进程和 [权限网关](../gateway.go)；窗口由 [Win32 客户端](window.cc) 创建，渲染使用随包的 Chromium Embedded Framework（CEF）。不要求用户安装 Chrome、Edge 或 WebView2。目录内需同时保留 window/、dist/、Node 服务和配置，不能单拷 EXE。此构建仅用合成数据，不覆盖任何已有工作区。

## 获取隔离 SDK

只需构建机有 Visual Studio 2022 C++、Windows SDK、CMake 3.21+ 和 PowerShell 7。复用本机 Go 1.24+、Node 24 和产品现有 node_modules 可构建完整开发目录。以 [CEF 官方二进制站](https://cef-builds.spotifycdn.com/index.html) 的 windows64 stable minimal 为准，取 150.0.26+g3457369+chromium-150.0.7871.323。以下示例以全新绝对路径 $Build 开始，下载到该目录。已经有校验好的同版本开发包时直接指定解压目录 $CefRoot。

```powershell
$ErrorActionPreference='Stop'
$CefRoot=Join-Path $Build 'cef'
New-Item -ItemType Directory $CefRoot -ErrorAction Stop
$name='cef_binary_150.0.26+g3457369+chromium-150.0.7871.323_windows64_minimal.tar.xz'
$archive=Join-Path $Build $name
curl.exe -fsSL --proto '=https' ('https://cef-builds.spotifycdn.com/'+$name.Replace('+','%2B')) -o $archive
if ($LASTEXITCODE -or (Get-Item $archive).Length -ne 132044156 -or
    (Get-FileHash $archive -Algorithm SHA1).Hash -ne '1aaa6f741402f2abea0f6a7d36779fec3c734398' -or
    (Get-FileHash $archive).Hash -ne 'c9a56b734303c9958177cb2d64a8cfca3995e19a28ccbfabe586a2d9e69e5ac9') { throw 'CEF mismatch' }
tar.exe -xf $archive --strip-components 1 -C $CefRoot
if ($LASTEXITCODE) { throw 'CEF extraction failed' }
```

长度与 SHA-1 来自 [官方索引](https://cef-builds.spotifycdn.com/index.json)，SHA-256 为本次核验后本地计算。保留 LICENSE.txt、CREDITS.html。正式发布前需另审所有软件、资源和许可清单。

## 分别构建

从干净的产品仓根运行。$Build 是可复用的本地编译缓存目录，需与 CEF 版本、工具链和工作树绑定。$ComponentOut 和 $AppOut 各为未使用的绝对路径，不能覆盖原有数据。$Cmake 为 cmake.exe 的路径。

```powershell
$script='desktop/go/host/native/build.ps1'
# 只取可复用窗口，生成 $ComponentOut/window/
pwsh -NoProfile -File $script -CefRoot $CefRoot -Build $Build -Output $ComponentOut -Cmake $Cmake -WindowOnly
# 全目录集成，已包含窗口，无需先调用上一条命令
pwsh -NoProfile -File $script -CefRoot $CefRoot -Build $Build -Output $AppOut -Cmake $Cmake -Go $GoExe -Modules $Modules
& "$AppOut/AskSolver.exe"
```

[构建脚本](build.ps1) 以 /Z7 编译 SDK 的 libcef_dll_wrapper 和本项目 DLL，启用官方 [Windows bootstrap 沙箱](https://chromiumembedded.github.io/cef/sandbox_setup)。AskSolverWindow.exe 是本地 bootstrap.exe 的同字节副本，加载同名 DLL。DLL 在没有 sandbox 指针时拒绝启动。一个进程创建顶层 HWND 和 CEF 子窗口，渲染、网络等子进程仍使用相同 EXE。禁用硬件加速，Chromium 仍可有软件合成子进程。首开无需安装或下载渲染引擎。

## 主控接入契约

1. 将整个 window/ 放到宿主 EXE 旁。Go 的 [native_windows.go](../native_windows.go) 使用 `-tags nativecef` 编译，GUI 使用 `-ldflags="-H=windowsgui"`。[原浏览器入口](../browser_windows.go) 由互斥构建条件排除，缺组件直接失败。未切换的旧 build.ps1 只作开发对照。
2. 每次启动在应用根生成专有 .browser- 加十进制随机后缀的临时目录，窗口工作目录为 window/。父进程通过匿名 stdin 管道写一行 ASCII `127.0.0.1:<port> <64位小写十六进制票据> <临时目录名>\n`。只接受非特权端口。窗口内部拼出 /play 入口，片段由 [host.js](../host.js) 清除并兑换；票据不放进命令行。生产接入应改为每用户可写的独立数据根，调整 profile 路径协议并校验所有重解析点。目前使用 MAX_PATH 和可写开发目录。
3. 保留 [主生命周期](../main_windows.go)、[命名管道](../pipe_windows.go) 与 [Node 入口](../../../../runtime/go-host-entry.ts)。Go 绑定随机 IPv4 环回端口，验证 Host、Origin、单次票据和宿主令牌，Node 保留 TS 会话与业务写入权。窗口不暴露文件或命令执行 JS 桥。只允许本次同源主框架，拒绝弹窗、下载和权限提示。外链、导出、打印、输入法、辅助功能仍需产品适配，不能假定浏览器原功能全部保留。
4. WM_CLOSE 先经 TryCloseBrowser，再由 OnBeforeClose 结束消息循环和 CefShutdown。Go 收到窗口退出后撤销连接、通过 stdin EOF 等待业务写入、释放工作区锁；独立 Job Object 兜底。应避免在无退出确认时覆盖版本。窗口组件、Go、Node、UI、worker 应按一个受校验的版本目录切换。

## 验收

```powershell
node desktop/go/host/check.mjs $AppOut $Modules native
```

仅对新的测试副本运行。它写合成研究，打开两次自有 Win32 窗口，使用 Playwright 连接该 CEF 的专用调试端口，不启动其他浏览器。验证 /play、/solver/real、工作区锁、未授权访问、弹窗、离线流式错误、保存与重开、模块和 WM_CLOSE 回收。日常启动不传 -probe。测试接口及开发数据目录不能直接用作正式发行。尚未集成求解器、真实模型、安装和升级。
