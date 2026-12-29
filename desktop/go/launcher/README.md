# AskSolver DesktopV1 Windows 分发

Windows amd64，Go 1.24，Node 24。仅支持自有 CEF 窗口。安装器、安装后的启动器和版本目录内的宿主各自独立。用户从正式发布获取一个自包含的 `AskSolver-<版本>-win-x64.exe`。双击后，原生反馈窗显示检查签名、验证安装包、解压或检查目录等实际阶段。用户可以取消。勾选“创建桌面快捷方式”后，仅在宿主确认就绪时尝试创建本机 AskSolver.lnk，不覆盖同名文件。日后打开 `%LOCALAPPDATA%\AskSolver\DesktopV1\AskSolver.exe`。不修改注册表、系统浏览器、系统目录或旧工作区。

## 签发端

通道为 `asksolver/tyRant-yun/AskSolver/win-x64/desktop/1`。序号 1 仅对应首发 v0.4.0。由发布负责人在独立、已验收的全新产品目录打包。按 [DesktopV1 发布与回退流程](../../../docs/windows-release-updates.md)核对干净产品提交对应的标签 `$tag` 与严格递增的正式序号 `$sequence`。保留完整 ZIP 和两份票据。有同通道前驱时保留差分或无收益证据。适用增量时另用 `delta` 和 `verify-delta` 核验签名差分及完整包重建。

1. 在产品仓库根目录设置 `$go` 为 Go 可执行文件的绝对路径，`$public` 指向受信发布公钥 SPKI PEM，RSA 3072 至 8192 位。设置独立的 Go 缓存和临时目录。`$commit` 是产品 40 位提交。`$payload` 须包含 `go build -tags nativecef,product` 生成的 AskSolver.exe、配套 window 组件（含 [候选构建](../candidate/README.md) 生成的 `window/asksolver.ico`）和授权材料、Node、runtime.mjs、dist、引擎及其资源。主控须在打包前完成来源、宿主、引擎、许可与无私有数据检查。打包会核对干净的 dist/build.json 和产品构建标签，但不能代替上述审核。仅发布受控目录，禁止使用运行后的工作区。
2. 使用两个不存在的目录 `$stage` 和 `$out`。构建脚本强制 Go 离线，独立编译含公钥的启动器。保留可信构建环境和 stage 的访问控制，切勿签署外来或未经复核的 stage。

~~~powershell
node desktop/desktop-release.mjs pack $go $public $sequence $tag $commit $payload $stage
if ($LASTEXITCODE) { throw "Desktop pack failed" }
~~~

3. 核对 stage 中的 desktop.build。仅发布负责人可通过现有的受控签发器向下列子进程 stdin 传递对应的 PEM 字节。不要把私钥放入参数、环境、工作目录或日志。签发和验证都要求同一公开密钥。SHA256.txt 覆盖此处产生的四个附件，其他附件需由发行流程另行核验。

~~~text
node desktop/desktop-release.mjs sign PUBLIC_SPKI_PEM NEWLY_BUILT_STAGE NEW_RELEASE_DIRECTORY
~~~

~~~powershell
node desktop/desktop-release.mjs verify $public $out $sequence $tag $commit
if ($LASTEXITCODE) { throw "Desktop verification failed" }
~~~

4. 保留同一组签发产物，交由[组装与成品验收](../candidate/README.md)核对。verify 离线检查两份签名、序号、版本、提交、EXE 与 ZIP 长度和 SHA-256，还逐段比对内嵌的启动器、ZIP、票据和尾部。初次安装须在运行前从可信环境核对安装包。这里使用 RSA-SHA256 分离签名，未做 Windows Authenticode。签发后再改 EXE 字节会破坏校验，不能直接在尾部追加证书。

| 文件 | 行为 |
| --- | --- |
| `AskSolver-<版本>-win-x64.exe` | 启动器 + ZIP + 原始更新票据 + 4 字节小端票据长度 + ASCII ASDESK01。无需在线下载其他组件。 |
| AskSolver-desktop-win-x64.zip | 完整应用，含签入目录树的公开元数据 dist/assets/desktop-v1.json。打包不改源目录。 |
| AskSolver-desktop-win-x64.ticket | LF 连接的通道、序号、标签、提交、ZIP 长度、ZIP SHA-256、目录树 SHA-256、启动器长度、启动器 SHA-256 和前九行的 RSA-PKCS1-v1_5 SHA-256 签名。无尾部换行，签名为标准 Base64。 |
| AskSolver-desktop-win-x64.installers.ticket | 通道加 /installers/1、序号、标签、提交、更新票据 SHA-256、安装包名、长度、安装包 SHA-256 和前八行的同算法签名。 |
| SHA256.txt | 签发目录覆盖上述四件。组装后的发布清单还覆盖独立技能包。 |

压缩载荷上限 1800 MiB，启动器 32 MiB，解压总量 4 GiB，最多 30000 项，票据 8192 字节。保留单文件 EXE 和原样 ZIP，分别按流读写并验签，不把大包读入 JS 数组。为下载、解压、新旧版本并存留足磁盘空间。目标超过上述预算时阻断发布，另行设计分卷与签名，不能截断或直接放宽限制。

## 宿主与恢复

- 启动根持有独占 launcher.lock，安装和更新不能与另一启动器实例并行。宿主单独锁住 data 和应用互斥体。安装器只管理根下 AskSolver.exe、desktop.json、launcher.lock、versions 和 updates。正式宿主必须使用独立的 data；窗口 profile、运行日志、Python 缓存等不可写入程序版本树。
- 由已安装启动器接受拖入的新版 EXE，作为数据打开，核对启动器摘要及完整更新票据，再验 ZIP 和解压后的目录。也可在已安装的 AskSolver.exe 后传 `--install <绝对 EXE 路径>` 或 `--install <绝对更新票据路径>`，票据旁须有同名通道 ZIP。加载包内应用时不会执行下载的外层启动器。安装后的根启动器固定使用首次安装的信任锚；不自动轮换公钥或替换自身。安装包票据可通过桌面「更多 → 更新与恢复」本地检查，页面只确认票据，不能据此声称 EXE 字节已核对。完整版同时支持下述应用内更新。
- 版本目录为 `versions/<ZIP SHA-256>/app`。仅接收安全的 Windows 路径组件，拒绝大小写冲突、设备名、链接、特殊文件、旧 WebView2 和开发工作区。目录清单按原始路径排序，目录条目为 `D path/`，文件条目为 `F sha256 length path`，每条含 LF。安装先在随机同卷目录解压，逐文件比对后移动。重开再次比对签名与完整清单。显式重装可修复损坏的当前版本，原内容保存在 versions/.recovered-*。回退后活动版低于历史最高序号时，只有票据与活动版完全相同的原包可以补回缺失或损坏的目录。修复不降低最高序号，也不改变重试资格。不会自动删除历史版本或打开其他数据目录。
- 开始试运行前持久化最高票据，保留原活动版本。产品宿主的 stdout 匿名管道须在约定就绪点发出 `AskSolver.DesktopV1 ready` 单行。等待上限 60 秒。就绪后原子切换，直至宿主退出才释放锁。就绪前 exit 2 或正常取消不触发回退，允许显式重试。错误或超时等子进程退出后，才尝试先前已确认的版本。就绪后崩溃不自动开第二个窗口。使用 `--rollback` 仅尝试前一确认版本，保留最高序号。引擎与用户数据的兼容性由发布负责人另验，不做用户数据回滚。
- desktop.json 持久化完整签名票据。此处防重放针对下载和安装流程，假定本机用户目录及本地状态受信。不能抵御有权替换根启动器、回滚整个安装目录的同权限攻击者。异常断电可能留下 .stage-* 或未选择的版本目录，保留给人工复核。不能把可用版本目录当成数据备份。

## 应用内更新

- 在研究配置的“更多 → 更新与恢复”中检查更新、控制启动检查、创建桌面快捷方式，或安排下次回退。新版本通过非模态入口提示，下载前核对版本和下载大小。匹配基线可用签名增量，重建后仍须核验完整包。只有点击“下载并在下次启动时安装”才开始下载。保持应用打开，下载中可取消，下载完成后可撤销安排。正常关闭后，再打开稳定入口或原安装包，启动器重新核验后试运行。取消试运行不触发旧版本自动拉起。再次启动旧安装包不会降级。
- 默认每次启动后异步检查一次官方 GitHub Releases。首个响应最多 1 MiB、15 项，仅检查最多 4 个合格稳定版本的固定名称票据。仅通过 HTTPS 请求 api.github.com 与 github.com 的官方固定仓库路径，允许名单中的发行附件域重定向。拒绝用户 URL、跨域任意重定向、非默认端口和未签名信息。只取版本号、附件名和签名数据，不使用发行正文或下载 URL。自动关闭标记为 updates/manual，手动检查仍然可用。隔离联调不允许联网时可提前在**合成安装根**建立 updates/manual 空文件。
- 整包流式下载至 updates 下的新临时目录，校验大小及 SHA-256 后才一次重命名为 ready。计划绑定当前版本摘要和目标摘要，不接收路径。应用退出时取消并等待工作线程。重开后校验原版本、目标签名、归档摘要与完整目录树。失败保留可用版本，回退不降低最高序号。只在上次试运行被取消时允许重新取得同一份已签票据。未实现网络断点续传，异常断电后未完成的 .loading-* 目录留给人工检查。

### 正式宿主接线

由集成分支在 go.work 登记本模块。仅 product 引入 `asksolver.local/launcher/updates`，以当前宿主 EXE 所在的绝对 app 路径调用一次 `u := updates.New(root)` 并 `defer u.Close()`。开发树和缺少身份的版本禁用服务。host.js 仅对同源精确路径 `/_host/updates` 附上 X-Host-Session。网关完成 Host、Origin、claimed 和唯一 X-Host-Session 验证后，直接将该 POST 交给 `u.ServeHTTP(w,r)`。不能转发到 Node 或开放给通用工具。处理器仅复核请求形状，不掌握主窗口令牌。未接入时保留离线票据和手动入口。

JSON 请求至多 512 字节，要求 Content-Type 为 application/json。action 可为 status、auto、check、enable、disable、download、cancel、rollback、unqueue 或 shortcut。download 还须附带当次返回的 offer 摘要。其他操作不接受下载目标。响应含 phase、automatic、rollback、可选的 tag、bytes、received、offer、pending。自动检查和下载立刻返回状态，进行中轮询 status，不占用启动等待。更新服务无执行程序的权限入口。

## 轻验

在本目录运行 `go test -count=1 ./...`、`go vet ./...` 和 `go vet -tags pack ./...`。若父 go.work 还未登记 launcher，单次设置 GOWORK=off。测试生成临时 RSA 密钥与隔离工作区，用模拟宿主检查激活、取消、回退、修复和重放。`go test -tags progresscheck -run TestInstallerWindow ./startup` 单独短暂显示真实反馈窗。测试快捷方式仅写临时目录。网络使用模拟 Transport。真实签发、CEF 启动、完整资源、数据读写和用户可见恢复须对最终整合包另验。
