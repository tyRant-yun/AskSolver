# Contributing to AskSolver · 参与 AskSolver

[English](#english) · [简体中文](#简体中文) · [Roadmap / 路线图](ROADMAP.md)

## English

AskSolver welcomes developers, researchers, poker learners, designers and translators. You do not need to build the solver to make a useful contribution.

### 1. Choose a contribution path

- **Ideas, research or collaboration:** start in [Discussions](https://github.com/tyRant-yun/AskSolver/discussions) (Ideas, General or Q&A). Bring a question, why it matters and any existing evidence. Chinese and English are both welcome.
- **Reproducible bugs and agreed, actionable work:** use the owning repository's Issues. For the product, start with [the issue chooser](https://github.com/tyRant-yun/AskSolver/issues/new/choose). Search existing issues first. Try [good first issue](https://github.com/tyRant-yun/AskSolver/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) or [help wanted](https://github.com/tyRant-yun/AskSolver/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22help%20wanted%22) when tasks are available.
- **Small, focused fixes:** documentation, translation and straightforward bug fixes can go directly to a fork, branch and PR; explain the problem and how you checked it.
- **Major changes:** discuss a feature, algorithm, architecture, public contract or file format before implementing it. Use a draft PR if a prototype helps the discussion. Link that decision in the PR.
- **Security:** follow the [security policy](SECURITY.md). Do not report vulnerabilities in public Issues or Discussions. Respect the [community code of conduct](CODE_OF_CONDUCT.md).

A first no-build exercise: open the 77 study on Q♠ 8♥ 4♦ in either language, select 7♠7♥, and follow an available turn branch. Compare the screen with the quick-start instructions. Report a mismatch with the exact link and locale if you find one; a successful check is useful feedback, not a reason to manufacture an issue or code change.

Open collaboration via the shared Discussions is welcome, including cross-repository work. Please direct a concrete bug or PR to its owner below so it does not get implemented twice.

### 2. Pick a scope, from light to deep

| Scope | Where to begin |
| --- | --- |
| No build needed | Try the [public precomputed study](https://tyrant-yun.github.io/AskSolver/en/sandbox/?case=astra), read the docs, reproduce a visible problem or review a tutorial. Report the exact version or URL, locale, reproduction and expected/observed result. Never upload a private hand. |
| Product development | Use the [source map](docs/source-map.md), [engineering guidance](AGENTS.md) and [current component/capability status](docs/current-status.md) to find the affected UI, research service, harness, practice or desktop path. Distinguish source workbench and shipped worker. See [local setup](#local-setup--本地启动). |
| Solver or general research | Rust/CUDA algorithms, numerical correctness and archives belong to [AskSolver-Core](https://github.com/tyRant-yun/AskSolver-Core/blob/main/CONTRIBUTING.md). Opponent policies and offline evaluations belong to [AskSolver-Bot](https://github.com/tyRant-yun/AskSolver-Bot). Each repository owns its technical requirements. Use [native solver upgrades](docs/desktop-solver-upgrades.md) and the [component lock](components.lock.json) for a reviewed Product integration. |

### 3. Pull requests

1. State the **Know Why** (problem, user-visible result, previous decisions/evidence) and **Know How** (implementation boundary, alternatives and trade-offs when relevant). For a typo, one sentence is enough.
2. Choose tests by actual [impact](docs/test-impact-plan.md). For behavior changes, exercise the actual entry point and a relevant negative/regression case. For algorithm, precision or performance claims, include independently checkable expected results or a matched baseline; fix inputs, hardware, tree and quality criteria before comparing. Link exact candidate evidence rather than repeating a run.
3. Report what actually ran, what passed or failed, and what remains untested or unavailable. Passing a small test does not establish wide-tree behavior, release acceptance or model quality. The [PR template](.github/pull_request_template.md) and [validation guide](docs/validation.md) show how.
4. AI-assisted code and research are welcome. The contributor must understand, review and take responsibility for the proposed change and evidence, including source and licensing. Do not submit unreviewed generated output or claim unperformed tests.
5. Keep PRs focused, preserve supported behavior and the independent evidence base. Do not upload API keys, release/signing credentials, personal logs, private hands/ranges, raw archives, device identifiers or build output. Use sanitized fixtures and bounded experiments; keep negative findings and the [engineering postmortems](docs/postmortems/README.md) traceable.

First-party software and engineering documentation use [AGPL-3.0-or-later](LICENSE); check [license scope](LICENSE-SCOPE.md) for third-party code, data and assets. Only contribute material you have permission to submit. Maintainers decide what merges after review; contributors need no production credentials and do not have to publish a release.

## 简体中文

欢迎开发者、研究者、扑克学习者、设计师和翻译者参与 AskSolver。不必先学会构建 Solver 才能贡献。

### 1. 选择参与方式

- **想法、研究或协作：** 在 [Discussions](https://github.com/tyRant-yun/AskSolver/discussions) 开始（Ideas、General 或 Q&A），说明问题、价值和已有证据；中文与英文均欢迎。
- **可复现问题和已明确的任务：** 在所属仓库提 Issue，主产品从[问题入口](https://github.com/tyRant-yun/AskSolver/issues/new/choose)开始。先搜索现有问题；有任务时可查看 [good first issue](https://github.com/tyRant-yun/AskSolver/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) 或 [help wanted](https://github.com/tyRant-yun/AskSolver/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22help%20wanted%22)。
- **小而明确的改动：** 文档、翻译和简单 Bug 修复可直接 Fork、建分支并提 PR，说明问题和检查方式即可。
- **重大改动：** 新功能、算法、架构、公共契约和存档格式等，先讨论目标及取舍，再着手实现；也欢迎通过 draft PR 展示原型。提交 PR 时关联讨论结论。
- **安全问题：** 按[安全政策](SECURITY.md)处理，不要在公开 Issue 或 Discussions 披露漏洞。遵守[社区行为规范](CODE_OF_CONDUCT.md)。

一个无需构建的入门练习：从任一语言进入 Q♠ 8♥ 4♦ 的 77 固定解，选择 7♠7♥，沿存在的分支走到转牌，对照快速入门说明。若有差异，请附准确链接及语言；若没有差异，成功验证也是有价值的反馈，不必为了提交贡献而人为制造 Issue 或改动。

欢迎通过统一的 Discussions 开展包括跨仓在内的开放合作；具体 Bug 和 PR 回到所属仓库，避免重复实现。

### 2. 从轻到重选择范围

| 参与层级 | 起点 |
| --- | --- |
| 无需构建 | 试用[公开固定解](https://tyrant-yun.github.io/AskSolver/sandbox/?case=astra)、审阅文档、复现产品问题或核对教程。反馈版本或 URL、语言、复现步骤、实际和预期结果。不要上传私人牌谱。 |
| 产品开发 | 从[源码地图](docs/source-map.md)、[仓库工程约束](AGENTS.md)与[当前组件及能力](docs/current-status.md)定位 UI、研究服务、Harness、练习或桌面链路；区分源码工作台和正式 worker。见[本地启动](#local-setup--本地启动)。 |
| Solver 或算法研究 | Rust/CUDA 算法、数值正确性和策略档属于 [AskSolver-Core](https://github.com/tyRant-yun/AskSolver-Core/blob/main/CONTRIBUTING.md)；对手策略和离线评测属于 [AskSolver-Bot](https://github.com/tyRant-yun/AskSolver-Bot)。各仓维护自身技术要求。已审核的 Product 集成按[原生升级流程](docs/desktop-solver-upgrades.md)和[组件锁](components.lock.json)进行。 |

### 3. PR 约定

1. 说明 **Know Why**（问题、用户可观察结果、既有决策或证据）和 **Know How**（实现边界，必要时说明方案取舍）。简单错字一句话就够。
2. 按实际[影响面](docs/test-impact-plan.md)选验收。行为改动覆盖真实入口及相关反例或回归；算法、精度、性能声明需要可独立核查的预期结果或匹配基线，比较前固定输入、硬件、树及质量标准。关联确切候选的既有证据，不重复跑同一检查。
3. 写清实际运行项、结果和未验收或受阻项。小局通过不证明宽树行为、发布验收或模型质量。参考[PR 模板](.github/pull_request_template.md)和[验证指南](docs/validation.md)。
4. 欢迎使用 AI 辅助代码和研究；贡献者须理解、审阅并对改动及证据负责，包括来源与许可。不要提交未经审核的生成内容或声称未运行的测试已经通过。
5. PR 范围明确，保护已有受支持行为和独立证据。不要提交 API key、发布签名密钥、个人日志、私人牌谱及范围、原始存档、设备标识或构建产物。使用脱敏夹具和有预算的实验；保留负向结果和[工程事故及取舍](docs/postmortems/README.md)的可追溯性。

项目自有软件与工程文档采用 [AGPL-3.0-or-later](LICENSE)，第三方代码、数据与素材见[许可范围](LICENSE-SCOPE.md)。只提交你有权贡献的内容。维护者在审核后决定是否合并；外部贡献者不需要正式发布凭据，也不需要发安装包。

## Local setup · 本地启动

If you only want to study a hand, use the [stable Windows release](https://tyrant-yun.github.io/AskSolver/en/windows/). The steps below start the source workbench; desktop updates, native workers and preview channels have separate build entry points.

只想研究牌局，请使用[Windows 正式版](https://tyrant-yun.github.io/AskSolver/windows/)。以下步骤启动源码工作台；桌面更新、原生 worker 和试用通道有独立的构建入口。

On Windows, install Git, Node.js 24, Python 3.13 with the `py` launcher, Rustup, MSVC x64 C++ tools and the Windows SDK. Use the Rust version in the [toolchain file](engines/postflop/rust-toolchain.toml).

在 Windows 安装 Git、Node.js 24、Python 3.13 和 `py` 启动器、Rustup、MSVC x64 C++ 工具和 Windows SDK。Rust 版本以[工具链文件](engines/postflop/rust-toolchain.toml)为准。

```powershell
git clone https://github.com/tyRant-yun/AskSolver.git
cd AskSolver
npm ci
npm run rules:setup
npm run solver:build
npm run build
npm start
```

Use your own fork instead of cloning the upstream URL if you want to push changes; use a dedicated topic branch. Open the [research workbench](http://127.0.0.1:5174/solver/real) in a browser. Read the [quick-start example](site/quick-start.md) to choose a board and ranges. The practice entry is [/play](http://127.0.0.1:5174/play). The optional HU Bot needs a sibling repository at the pinned commit; see the [runtime and data guide](docs/running.md). Press Ctrl+C in the terminal to stop the local service.

要推送改动时改用先前 Fork 后的仓库 URL 并新建主题分支。在浏览器打开[研究工作台](http://127.0.0.1:5174/solver/real)，用[入门示例](site/quick-start.md)熟悉牌面和范围。练习入口为 [/play](http://127.0.0.1:5174/play)。可选 HU Bot 需要相邻的 Bot 仓和锁定提交，见[运行与数据说明](docs/running.md)。停止本地服务可在启动终端按 Ctrl+C。

### Documentation and site checks · 文档与网站检查

Keep Chinese and English release information aligned. Edit the [site generator](scripts/site/) and [llms.txt](llms.txt); `site/` is public and must contain only publishable material. Run the relevant checks below from the root. The first command regenerates pages only when editing site templates or indexes; the second checks site/release consistency. Ordinary prose changes only require their applicable documentation and link checks.

中英文 README 同步发布信息。编辑 [site 生成器](scripts/site/)及 [llms.txt](llms.txt)；`site/` 为对外发布目录，只保留可公开素材。在仓库根按改动选择以下检查：仅修改站点模板或索引时运行第一条重新生成页面；第二条校验网站与发行一致性。单纯文档改动只执行适用的内容与链接检查。

```powershell
node scripts/site/build.mjs
node scripts/check-release-site.mjs
py -3 scripts/docs-check.py
git diff --check
```

The [task record index](docs/task-packs/README.md) is generated by `node scripts/task-index.mjs`; refresh it if task records are added or renamed and check drift with `node scripts/task-index.mjs --check`.

[任务记录索引](docs/task-packs/README.md)由 `node scripts/task-index.mjs` 生成。新增或重命名任务记录后刷新，使用 `node scripts/task-index.mjs --check` 检查漂移。

[Product delivery / 产品交付](docs/product-delivery.md) · [Windows packaging / Windows 打包](docs/product-release-baseline.md) · [Site release / 官网发布](docs/site-release.md)
