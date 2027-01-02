# DesktopV1 候选构建

Windows x64。版本取自干净提交，正式序号按[发布与回退流程](../../../docs/windows-release-updates.md)核对。单个自解压 EXE 包含 Win32 窗口、CEF、Go 监管进程、React、Node 服务和 CLI、研究技能、CPU 与 CUDA 组件。启动器留在 %LOCALAPPDATA%\AskSolver\DesktopV1\AskSolver.exe，程序目录为 `versions\<ZIP SHA-256>\app`，工作区为 data。不自动迁移旧目录。用户安装步骤见 [INSTALL-AGENT.md](../../../INSTALL-AGENT.md)。

默认使用 Visual Studio 2022。仅安装 Visual Studio 2026 的构建机可指定 `-CmakeGenerator 'Visual Studio 18 2026'`，使用支持该生成器的 CMake 和独立的空缓存目录。CEF 包装库与窗口必须使用同一生成器。

## 图标与开屏

构建机需要与锁文件匹配的 Playwright Chromium 无头程序。使用 `desktop/build-brand-icon.mjs` 将 `public/asksolver.svg` 渲染为 16 到 256 像素的九档图标。生成物仅放在构建目录。写入 Go 宿主和自有窗口 DLL 后才生成载荷清单，启动器在生成签名输入前完成资源写入。CEF 引导文件保持原样。运行时窗口直接使用资源 101，无需额外浏览器。

首装和重开均须检查标题栏、任务栏及开屏。移动色条只表示仍在工作，阶段来自签名校验、解压、目录校验、服务启动和工作台就绪。复测取消及快捷方式默认关闭。

## 一条命令做隔离演练

用新 PowerShell 7.4+ 进程从产品仓库根运行。准备已审计、与 package-lock.json 对应的 node_modules，Windows x64 Node 24.24.0、Go 1.24+（实测 1.27.5）、VS 2022 C++、CMake、[同版 CEF SDK](../host/native/README.md) 和经 [独立清单](../../../runtime/go-solver-assets.ts) 核验的引擎目录。`$core` 指向包含该提交 Git 对象的本地 Core 仓库。构建从固定提交读取[三街研究模块](../../../contracts/solver/paired-lock-engine.json)，逐件校验后写入 `paired-core/node_lock`，不读取 Core 工作区的未提交文件。全部路径参数使用绝对路径。输出必须是新的短路径。缓存仅在本线同一 SDK 和工具链下复用。切换 SDK 时改用空缓存。运行前关闭本次测试自己的旧窗口，避免会话互斥冲突。

引擎目录使用 d43a599 的教学档、固定兼容引擎、Node、配置、桥接文件和原构建回执。Compact、Resident 和 Study 须按 [Compact](../../../contracts/solver/compact-worker.json) 与 [Resident](../../../contracts/solver/resident-worker.json) 锁定的同一 Core 提交另行制作。逐项保留工具链、原始归档摘要和已验目录，复建候选时复用这份只读输入。旧发行目录不能直接通过新清单。切换 Core 时先审查变更，重建并核对各目录和清单，再提交摘要，不能从待安装目录反填可信值。

~~~powershell
pwsh -NoProfile -File desktop/go/candidate/build.ps1 -Commit (git rev-parse HEAD) -Output $fresh -Cache $cache -Node $node -Go $go -Cmake $cmake -CefRoot $cef -EngineSeed $seed -CoreSource $core -TemporarySigning
~~~

- 脚本核验干净提交、Node 指纹、CEF 150.0.26 minimal 原始解压目录的 974 项文件清单和本地签名公告，重建原生 DLL，按锁定摘要取用引擎和配置。检查 Compact 和 Resident 存储能力，不启动 GPU 求解。Vite 生产包要求 VITE_COMPACT_TRIAL=1。宿主启用 nativecef,product，使用 desktop/go/go.work。
- 测试签名器在内存生成一次性 RSA 密钥，签发进程通过 stdin 接收。新目录内只保留临时公钥、候选和证据。禁止分发演练输出。不要在实际用户目录启动它。重新打包会产生不同的公钥和安装包摘要。
- smoke.ps1 用新的合成配置启动已校验的完整 EXE，随后从稳定入口重开。预置关闭远程公告和自动更新。记录 Win32 启动提示、CEF 窗口、工作台挂载后启动提示消失、研究链接首次可用、活动票据、私有提交内存快照和关窗回收。关窗后逐项对照 ZIP 名称和目录；重开由启动器核验签名树。首次激活要求 Active 与签名票据逐字匹配。另用独立命名管道和合成数据检查语言偏好、随包 CLI 的授权及撤权，不向模型或求解器提交工作。服务检查直接连接 Node 的内部管道，不能替代宿主边界测试。
- 结果见 native.log、payload/solver-build.json、attachments.json、smoke.json、service.json。保留首装与重开的不同口径。日志中没有安装成功时应先查启动提示和系统防护，再核实目录、空间、单实例和签名。不要改写已验收的版本目录。
- 核对 `solver-build.json` 的 `solver.sixmax` 来源、17 个文件、数据授权说明摘要及内置解释器自检。`service.json` 的 `sixmax` 来自已安装服务的独立练习，固定 100 bb、UTG 首动弃牌，检查五名对手能完成本手、筹码守恒和缺表时不评分。保底次数与下注封顶分列。
- 启动器保留所有 `data` 路径段。发行目录按 `solver.sixmax.installedTables` 将三份原始 JSON 存放在 `tables`，来源锁和包清单里的相对路径不变。进程启动时在桌面版独立临时目录按固定摘要建立一次性包，原适配器从应用目录加载，验证完整包后才导入。加载成功后删除临时包，进程关闭时重试清理，后续进程不复用旧目录。

### 检查实际安装目录的读取器

用合成的 Windows 本地目录安装，至少让 `compact/solver/target/study/stream-*.sha256` 的完整路径超过 260 个字符。宿主必须从版本目录使用随包的求值 DLL。进入研究后打开入门解库，读取根节点和下注后节点，再沿过牌线发转牌和河牌。检查只读限制。目录能列出教学档只证明元数据可用。

在同一安装中通过工作台建立一份小河牌研究，使用 CPU 河牌固定的 1 线程，迭代上限设为 4 轮并记录实际轮数，先查策略，再从工作台和随包 MCP 读取双方 EV、EQ 和行动 EV。检查加注至 2.5× 的实际金额。退出并从稳定入口重开，复核同档读数。对照完整 ZIP 核实安装载荷的文件名、长度和摘要无变化，特别检查求值 DLL 的目录没有新文件。见 [Windows 桌面读取复盘](../../../docs/postmortems/2026-12-26-installed-readers.md)。

## 正式签发分界

1. 授权发布负责人使用同一命令，将 `-TemporarySigning` 换为 `-UpdatePublicKey $public -Sequence $sequence`。构建、签发核验和组装使用同一正式序号。仅输入受信更新公钥 SPKI PEM。此模式执行 scripts/verify-notice-pins.ts，检查公告与更新公钥分离、已审查的更新指纹、在线部署与新鲜度，并在 pack 完成后停止。公告未通过时不得降级至临时签名。复核引擎和窗口来源、对应源码、许可、完整可用性及 stage/desktop.build。
2. 按[启动器签发说明](../launcher/README.md)使用受控签发器把本次 stage 签到同一输出根下新建的 signed。私钥不进入参数、环境变量、工作树、脚本或日志。独立票据不提供 Windows Authenticode 身份。
3. 对同一干净提交运行下列组装命令。保留 signed 的四项原始清单。脚本验证票据及内嵌内容，将四个附件原样复制到新建的 release，从随包技能生成独立 ZIP，分别对照 Git 文件表和源文件逐字节校验两个 ZIP 内的技能，再生成五行 SHA256.txt。对六个文件复算摘要并调用线上回读使用的同一校验函数。Skill 的独立 SHA256 条目用于完整性核对，更新票据覆盖的是随包副本。

~~~powershell
pwsh -NoProfile -File desktop/go/candidate/assemble.ps1 -Node $node -Output $fresh -Commit (git rev-parse HEAD) -PublicKey $public -Sequence $sequence
~~~

4. release 目录提供六件基础附件。按 [DesktopV1 清单](../../../docs/windows-release-updates.md)另行生成并验证适用的签名增量、重建结果和增量清单，保留全量附件。签发后在专用环境验收实际成品。线上发布、部署和签名公告回读分开授权。正式附件可核实前保持旧官网与双语 README 的已发布版本。切换时按[官网发布流程](../../../docs/site-release.md)填写实际安装包大小和摘要，更新双语 README、静态安装指南、llms.txt 和发布记录，重建站点并执行 scripts/check-release-site.mjs。发布工作流只回读已上线的内容。
