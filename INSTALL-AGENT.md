# 让本机 Agent 安装 AskSolver

本指南与指定发行标签配套。若对应正式发布尚未公开或附件不完整，请等待发布；不要将开发候选或其他版本当作本版。

发布公开后，把下面这句话发给能下载文件、操作本机的 Agent。

> 请按 https://github.com/tyRant-yun/AskSolver/blob/v0.3.9/INSTALL-AGENT.md 在这台 Windows 电脑安装并启动 AskSolver 和当前 Agent 的研究技能，校验文件，等我亲自开启只读权限后检查连接。

## 给执行安装的 Agent

1. **确认环境和已有安装。** 仅支持 Windows x64。检查当前 Agent 已发现的技能、安装目录和运行中的工作台。复用可信的同版安装。已安装更名前的 v0.2.2 时，按应用内更新流程升级或手动下载新版 EXE。遇到其他版本、多个副本或来源不明的文件，先说明冲突，保留原件，不自动降级、关闭工作台或覆盖用户改动。
2. **从同一版取件。** 在官方 [v0.3.9 发布页](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.3.9) 获取 `SHA256.txt`、`asksolver-research-0.3.9.zip` 和下表中的一个 EXE。仅使用该标签的发布附件，不混用源码 ZIP、其他标签或第三方镜像。已下载的文件也要核验。

   | 本机条件 | 选择一个启动器 |
   | --- | --- |
   | 已有 Microsoft Edge WebView2 运行时 | `AskSolver-0.3.9-win-x64.exe` |
   | 缺少运行时或需要离线安装 | `AskSolver-0.3.9-win-x64-offline.exe` |

3. **先校验再使用。** 在独立临时目录下载。分别用 PowerShell `Get-FileHash -Algorithm SHA256 -LiteralPath $file` 计算 EXE 和技能 ZIP 的哈希，与清单中完整文件名唯一对应的 64 位十六进制值逐一比对。缺项、重名或不符时停止，不解压、不执行。EXE 未附 Windows 发布者签名。保留系统安全设置，遇到 Windows 或 WebView2 确认窗口交给用户处理。
4. **只装到当前 Agent。** 先检查 ZIP，拒绝绝对路径、越界路径、链接或重复条目。在空临时目录解压，确认只有顶层 `asksolver-research/`，内含 `SKILL.md`、`scripts/Find-AskSolver.ps1` 和 `references/`。按当前宿主的已配置技能目录放入整个文件夹。Codex 默认用 `~/.agents/skills/`，Claude Code 默认用 `~/.claude/skills/`。其他宿主先查其支持的位置。最终路径应是 `<技能目录>/asksolver-research/SKILL.md`。同名目录逐文件比对，相同就复用，有差异先保留并报告。不要重复嵌套或同时安装到多个目录。按宿主要求刷新技能或开启新会话。
5. **启动工作台。** 把已校验的 EXE 保存在用户可长期访问的位置，例如 `~/Apps/AskSolver/`。避免覆盖已有文件。若尚未运行，以当前用户身份启动一次并保持打开。让用户亲自在「打开研究 → AI 接入」选择「只读」。说明外部模型可能收到所查询的策略和范围。等待用户确认，不自动点击授权、共享视图或进入演示，不读取或复制凭据。
6. **只检查连接。** 在已校验的技能目录运行 `$app = & .\scripts\Find-AskSolver.ps1`，核实结果属于刚启动或已确认可信的工作台。按 [技能的连接步骤](skills/asksolver-research/SKILL.md#连接与权限) 用随附 CLI 调用 `capabilities.get`。仅当 `ok` 为 true 且 `data.permissions` 为 `read` 时报告只读连接成功。权限不符请用户调整，未授权则报告安装状态和待授权步骤。不要为验收读取研究内容、提交计算或写入 MCP 配置。

报告版本、EXE 与技能校验结果、技能是否已被识别以及连接状态。退出桌面后授权失效。升级后重新定位客户端，避免保存旧版本目录。只清理本次创建的临时文件。

## English

This guide accompanies the specified release tag. If the official release is not public or its assets are incomplete, wait; do not substitute a development candidate or a different version.

> Follow https://github.com/tyRant-yun/AskSolver/blob/v0.3.9/INSTALL-AGENT.md to install AskSolver and its research skill for this agent on my Windows PC. Verify the files, start the app and wait for me to grant read-only access before testing.

On Windows x64, use the [v0.3.9 assets](https://github.com/tyRant-yun/AskSolver/releases/tag/v0.3.9) listed above. Choose the standard EXE with WebView2 or the offline EXE without it. Verify both the EXE and skill ZIP against that release’s SHA256.txt before use. Stop on discrepancies. Keep Windows protections enabled. Install the single extracted asksolver-research folder only in the current agent’s skills directory. Reuse matching copies and preserve local changes. Launch the verified EXE once. Wait for the user to choose **只读** under **AI 接入**. Use the bundled CLI to check only capabilities.get and confirm data.permissions equals read. Never grant access, inspect credentials or start a solve. MCP is optional.

**升级与回退（GPU）：** 新版产生的 RLP 是绑定当前求解器构建的原始策略。回退旧版本前请在研究库生成完整研究（Full）；这一步不重新训练，原策略文件会保留，但可能需要额外磁盘与 CPU 时间。

**GPU upgrade/rollback:** An RLP from a newer worker is a build-bound raw policy, not a portable Full study. Before rolling back, create a Full study in the library. This does not retrain or delete the original policy; it may require additional disk space and CPU time.
