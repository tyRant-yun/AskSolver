# Riverline 换机接续与 CLI / MCP 边界

本页保留 Preview 2 时期的 CLI / MCP 接续记录。当前产品入口和发布身份先看[产品工作台接续基线](workbench-baseline.md)。

## 从哪个版本继续

- **产品开发**：私有 `tyRant-yun/poker_coach` 的最新 `origin/main`。Preview 2 的产品构建提交是 `9de4582e2069cd21948d97a81b599580fbcb8f57`，UI 源码树是 `a229220fc3b5526cbd834ef0529d4335892ada6e`。后续文档提交推进 main，不会改变已经发布的二进制身份。新包按[产品发布基线](product-release-baseline.md)的门禁，从验收过的最新 main 构建。
- **随包 CPU 内核**：私有产品仓的 `handoff/native-cpu-preview2` 固定在原生源码 `3fb73c86061ff85bda589665ecad6be6ed77ad3b`。这是内核独立历史，只在独立检出中使用，**不要合入产品 main**。公开 [riverline-solver](https://github.com/tyRant-yun/riverline-solver) 是研究仓，不能用它的 main 替代随包内核。工程复盘和图表见 [PR #7](https://github.com/tyRant-yun/riverline-solver/pull/7)。
- **实际分发**：[Preview 2](https://github.com/tyRant-yun/riverline-releases/releases/tag/v0.1.0-preview.2) 在独立公开发布仓。Release 标签是发布仓源码快照，不是产品提交。ZIP SHA-256：`fb1ddf3ccc4e85ca06c239d0cdfc717ad8d67a3ccaa5ba5cda73e4ee879affdc`；里面 EXE：`bd3710bcd31512aaa4abe7c43f7d4988039a9c22e2b6c7fae637d6cb720271ad`；其内核：`7afce99fdf137d9b21f708dfbab5ac698abf62f9139fc698eb8c7e3a8f7082ea`。

## 在新设备接续

已有产品工作区：先运行 `git remote -v`、`git status --short`，确认远端和未提交内容，再 `git fetch origin`。只有在干净的产品 main 上才用 `git pull --ff-only origin main`；有本地改动时保留原工作树，不强制重置。首次换机可把私有产品仓检出到约定的正式目录。内核另开目录：

```powershell
git clone --single-branch --branch main https://github.com/tyRant-yun/poker_coach.git poker_coach
git clone --single-branch --branch handoff/native-cpu-preview2 https://github.com/tyRant-yun/poker_coach.git riverline-native-cpu-preview2
git -C poker_coach rev-parse HEAD
git -C riverline-native-cpu-preview2 rev-parse HEAD
```

命令适用于尚未克隆的设备，已存在的目录不要覆盖。个人研究存档、未提交的产品改动、实验输出、签入凭证和依赖不是 Git 同步内容。这次接续不改变任何现有存档，也不把未审计的实验内容并入工作台。要试用产品，可直接下载已验收的 ZIP，不必重新编译。要重建内核，先确认 Rust 工具链及目标平台，从 `src/cpu/Cargo.toml` 构建 `riverline-independent`；Windows 正式候选用静态 CRT，并用 `RIVERLINE_INDEPENDENT_SOURCE_COMMIT` 嵌入刚检出的提交。用 `--describe` 核对提交和 `guarded-job-stdin/1` 等能力。源码在远端可取不等于已在新设备重建或通过验收。

## MCP 已存在，不等于发布版已适配

| 状态 | 当前事实 | 放行条件 |
| --- | --- | --- |
| 开发态 MCP | `scripts/mcp.mjs` 启动 `runtime/mcp.ts`；默认开发地址是固定的本机端口，可配置，并注册了不只读的工具。 | 可作协议和 schema 的参考，不把这个入口当产品交付。 |
| 正式 Windows 产品 | 桌面启动器为工作台启动专用运行时并读取动态端口；打包入口没有交付独立 MCP 客户端入口。 | 对准确的产品构建验证发现/握手、研究身份、只读授权和结果对照。 |
| 产品 CLI / MCP | 尚未接入或验收。 | 共用产品运行时的研究查询；不能自己开第二个写进程、直调原生内核、静默改树或回退到旧产品。 |

第一轮只做 `study list`、`study show`、`node query` 对应的只读查询，优先设计可测试的 CLI，再把 MCP 接到同一份版本化合同。发布入口由正式运行时提供可验证的发现与只读授权，不扫描端口、不复用通用写入会话。用内置「入门解库 · 翻牌到河牌」比较工作台与调用结果：同研究、同节点、同座位的行动、组合、频率、EV 及其单位一致；错节点、阻断组合、运行时未启动和越权请求要有明确错误。云端可做 schema 与静态检查；新 Windows 必须实际用打包产品跑一遍。未通过之前不开求解、取消、写存档或对外宣称支持。

GPU 是独立研究线：从内核同一基线和现有基准记录接续；研究产物不进入当前 CPU 发布流程，也不作为换机前置条件。对比以同树、同范围、同精度下到可查询的端到端成本为准。本次没有执行新的求解、宽树 benchmark 或 GPU 测试。
