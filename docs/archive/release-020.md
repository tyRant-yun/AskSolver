# Riverline 0.2.0 发布检查

从已合入的产品主干打包。来源由 dist/build.json、contracts/solver/compact-worker.json 和组件清单固定。仓库内 [研究 Skill](https://github.com/tyRant-yun/AskSolver/blob/d325c8e1e316a6847c87c3e783169c17bbf29dd0/skills/riverline-research/SKILL.md) 是发布包与桌面副本的同一来源。仅分发 Git 跟踪的技能文件，不包含本机配置或凭据。

1. 在隔离目录运行 desktop/test-research.mjs，检查只读授权、CLI、MCP、求解、河牌锁定、重启与结果对照。用 desktop/test-compact-trial.mjs 的 upgrade 模式验证三街保存、重开、报告和位置恢复。
2. 用 desktop/pack-compact-trial.ps1 打包两种启动器。校验标准版与离线版的内容差异。仅离线版包含固定的 WebView2 安装器。更新包保留协议容量及解压检查。
3. 在主仓执行 `git -c core.autocrlf=false archive --format=zip --output=riverline-research-0.2.0.zip HEAD:skills riverline-research`。核对顶层目录、相对链接及与 EXE 中的副本一致。校验清单列出两个 EXE 和 Skill ZIP。
4. 从同一标签发布 [安装说明](../../INSTALL-AGENT.md) 与三份附件及校验清单。旧客户端仍使用手动下载。未验证旧版本读取新 Standard 存档和回滚前，不能投送自动更新。
5. 回下载核对后再变更官网与两种语言的 README。核对 GitHub Pages 的发布树和公开安装链接。

模型解释仅供研究。确认具体牌面、行动顺序、组合、数值与解的质量时，以 [研究接口](../research-agent.md) 的结果为准。
