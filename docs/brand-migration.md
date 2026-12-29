# AskSolver 品牌迁移

Ask. Solve. Understand.

| 仓库 | 职责 | 迁移起点 |
| --- | --- | --- |
| [AskSolver](https://github.com/tyRant-yun/AskSolver) | 产品、双语官网、Agent 接入和 Windows 发行 | `c44719c` |
| [AskSolver-Core](https://github.com/tyRant-yun/AskSolver-Core) | CPU/CUDA 数值核、存档和基准 | `d58b588` |
| [AskSolver-Bot](https://github.com/tyRant-yun/AskSolver-Bot) | 训练对手、策略包和离线评测 | `d50705f` |

对应旧仓名是 `riverline`、`riverline-solver`、`riverline-bot`。原仓的 PR、标签和发行附件继续保留。旧分支从自己的提交接续，合入 AskSolver 时按功能差异审查。

## 固定组件

组件锁采用新仓地址，继续从同一 Git 提交读取相同的固定文件。品牌迁移当时的 Windows Compact CPU 固定 `14b0a077`，GPU Beta 固定 `8f44632d` 及其 Study 评估实现。产品内的传统查询 Worker 固定 `2b5ab132`。Bot 各独立策略包的完整提交和文件哈希见 [components.lock.json](../components.lock.json)。最新求解器 pin 不由本历史记录决定，见[当前产品版本](current-status.md)。

## Windows 工作区

现行 [DesktopV1](windows-release-updates.md) 使用 `%LOCALAPPDATA%\AskSolver\DesktopV1`，研究工作区在其 `data` 目录。跨通道手动安装，保留旧目录，程序不会自动迁移数据。

<details>
<summary>品牌迁移当时的安装目录、旧标识与兼容性检查（仅供追溯）</summary>

- v0.2.2 的正式更新序号是 7。签名通道、信任公钥和更新票据及 ZIP 的固定文件名沿用 v1。新安装包使用 AskSolver 文件名。更新 ZIP 中保留旧启动器所需的内部 EXE 别名。
- Windows 正式安装继续使用 `%LOCALAPPDATA%\Riverline\CpuS3Trial`，包括解库、草稿、WebView 用户目录、AI 配置及锁。DPAPI 的既有用户范围和附加熵继续用于同一个密钥库。手动安装新版时也使用同一目录。旧预览版仍使用自己的历史目录，可以通过解库导入入口接续。
- `.data/riverline-s1`、浏览器 IndexedDB 键、HTTP 和工具协议、解档格式及原生构建身份继续供已有客户端与存档使用。新配置优先使用文档中的 `ASKSOLVER_*`，此前同用途的 `RIVERLINE_*` 仍可读取。
- 旧技能目录适用于原版本。升级后按 [安装指南](../INSTALL-AGENT.md)安装 `asksolver-research` 并重新定位运行中的工作台。可执行文件和外部授权仍需分别验证。

## 保留旧标识的位置

历史版本、截图、演示视频和原始 benchmark 按记录的版本解释。已固定的组件快照、Bot 适配器目录、Rust 兼容库和原生 CLI、存档与协议字面量由各自产出者和消费者共同读取。旧下载库 `riverline-releases` 只作为历史发行证据。

Review 优先检查 [启动器的版本选择](../desktop/UpdateBootstrap.cs)、[打包时的旧 EXE 别名](../desktop/pack-compact-trial.ps1)、[环境变量兼容](../runtime/project-env.ts)、[AI 密钥库](../runtime/research/profiles.ts)以及 [技能的本机定位](../skills/asksolver-research/scripts/Find-AskSolver.ps1)。

</details>

## 当前图标源：Soft halo

暖白牌面、珊瑚橙后牌、对话尾、范围格与星芒组成 AskSolver 的图标。唯一矢量源为 [public/asksolver.svg](../public/asksolver.svg)，官网副本随站点构建生成并与源逐字节比较。产品页、研究助手及 favicon 使用同一个版本化 URL，分享图由同一矢量源渲染。[DesktopV1 构建](../desktop/go/candidate/README.md)从该 SVG 生成多尺寸 ICO，用于启动器、宿主和窗口组件。已经发布的签名附件、安装文件、历史截图与视频不修改。原有已安装应用在下次正式发版前仍显示其发行版本的内嵌图标。

当前资源检查：node scripts/site/build.mjs --check 与 node scripts/check-release-site.mjs。ICO 生成器见 [desktop/build-brand-icon.mjs](../desktop/build-brand-icon.mjs)；实际发行继续按 [产品发布门禁](product-release-baseline.md) 执行。
