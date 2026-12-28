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
    (Get-FileHash $archive).Hash -ne 'c9a56b734303c9958177cb2d64a8cfca3995e19a28cbcfabe586a2d9e69e5ac9') { throw 'CEF mismatch' }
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

## 宿主构建与接线

开发包使用 `nativecef`，数据保存在 EXE 同级的 dev-workspace。发布载荷须用本版 [窗口 DLL](window.cc)、[host.js](../host.js) 和接受下述字段的 [Node 服务](../../../../runtime/go-host-entry.ts)。在 desktop/go/host 下构建正式 GUI 宿主，保留 Go 构建信息。打包器在外部准备完整且经过身份校验的 $Payload。

```powershell
& $GoExe build -buildvcs=false -tags "nativecef,product" -trimpath -ldflags="-s -w -H=windowsgui" -o "$Payload/AskSolver.exe" .
```

- [正式构建](../product_windows.go) 排除系统浏览器入口，忽略开发参数，包括 -probe。窗口文件缺失会提示修复。使用 Local\AskSolver.DesktopV1 互斥体，另以独占文件保护跨会话写权。Launcher 应传入当前用户本机的绝对 LOCALAPPDATA。工作区位于 %LOCALAPPDATA%\AskSolver\DesktopV1\data，启动时拒绝重解析目录，不扫描或迁移其他数据。
- Go 仅监听随机 IPv4 回环端口。传给 Node 的 stdin 首行 JSON 含 pipe、key、host，正式构建另含绝对路径 dataDirectory。父进程只传 SystemRoot 和隔离的 TEMP、TMP、LOCALAPPDATA、APPDATA、USERPROFILE。Node 完成组件校验并开始监听管道后输出 `ready\n`。网关核对管道所属 PID，保留 Host、Origin、单次票据和会话令牌验证。业务写入由 Node 独占。
- [窗口进程](../native_windows.go) 以单独的 .browser-数字 目录作为自己的用户环境，正式版在 data 同级创建。匿名管道只传一行 `127.0.0.1:<port> <64位小写十六进制票据> <目录名>\n`。DLL 核对目录名与专属 LOCALAPPDATA。启动票据进入 /solver/real 的片段后立即由 host.js 清除和兑换。窗口只允许同源主框架，禁止新窗口和站外导航，拒绝权限请求。没有特权 JS 桥。
- [宿主](../main_windows.go) 在组件检查期间显示可关闭的提示。首次 /play 的 React 页头挂载且取得已授权窗口连接后，正式宿主经继承的 stdout 管道输出 `AskSolver.DesktopV1 ready\n` 一次并关闭该管道。该回执只确认工作台连接，游戏库按需创建，求解与数值另验。准备阶段取消或重复启动返回 2，错误返回 1，正常关窗返回 0。启动器应区分无回执时的退出码，避免对取消或忙碌执行回退。
- WM_CLOSE 交给 TryCloseBrowser，OnBeforeClose 结束消息循环。渲染进程异常会触发关窗并报告故障。网关停止接收请求，留两秒供已进入的请求完成，阻塞流随后断开。Node 收到 stdin EOF 后继续等已接收的操作结束，Go 等进程退出再放锁。未上传完成的内容不能保证恢复。若保存耗时较长，显示等待提示。强制结束宿主时 Job Object 负责终止子树，不能保证事务已提交。

## 输入、导入与导出

- 保留系统输入法和 CEF 自带编辑命令。右键只保留撤销、重做、剪切、复制、粘贴、全选，沿用原菜单的启用状态和语言。编辑框可用 Ctrl+C、Ctrl+V。网页不能获得后台读取剪贴板的权限。
- 研究库使用现有原生多选框。一次选中同一份 .rls 和 .json 回执，由服务继续验证来源与内容。选择文件不会赋予页面任意读取目录的权限。
- [导出规则](actions.h) 仅接收同源 Blob、匹配的文件名和类型。练习牌谱、范围行动线、工作区等 JSON 和指定 Markdown 由 CEF 打开“另存为”。请选择应用目录以外的本机目录并保留扩展名。渲染进程只能建议文件名，用户在系统对话框中决定保存位置。取消不会选择默认路径。下载中断会提示检查磁盘和权限。页面生成了备份不代表文件已写完，关闭前请确认保存完成。
- 新建工作区时，宿主在首次成功的启动票据兑换响应中附带一次欢迎标记。欢迎窗使用本地中英文文案，可以按 Esc 关闭。刷新、重开或保留数据升级不再弹出。页头保留 Discord 和 GitHub Star 入口。
- 点击官网、已知问题、Discord 邀请、GitHub 项目或内置的 AskSolver GitHub 固定来源时，原生提示显示完整地址，默认取消。确认后通过 Windows 资源管理器交给默认浏览器，避免浏览器随应用进程树关闭。失败时可按 Ctrl+C 复制提示。仅接受有用户手势的本机主框架请求，地址须与内置常量完全一致。不自动打开模型或用户提供的地址。新增官方页面时需审查具体地址。

## 验收

```powershell
node desktop/go/host/check.mjs $AppOut $Modules native
```

仅对新的 nativecef 开发测试副本运行。它写合成研究，打开两次自有 Win32 窗口，使用 Playwright 连接该 CEF 的专用调试端口，不启动其他浏览器。验证 /play、/solver/real、工作区锁、未授权访问、弹窗、离线流式错误、保存与重开、模块和 WM_CLOSE 回收。该开发测试依赖 -probe，不能用于正式构建。正式构建需在隔离 LOCALAPPDATA 下另测回执、重复启动、工作区路径和退出。
