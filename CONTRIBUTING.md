# 在本地开发 AskSolver

只想研究牌局，请用[Windows 正式版](https://tyrant-yun.github.io/AskSolver/windows/)。以下步骤启动源码工作台。桌面更新、原生 worker 和试用通道有独立的构建入口。

## 启动源码工作台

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

在浏览器打开[研究工作台](http://127.0.0.1:5174/solver/real)。用[入门示例](site/quick-start.md)熟悉牌面和范围。练习入口为 [/play](http://127.0.0.1:5174/play)。可选 HU Bot 需要相邻的 Bot 仓和锁定提交，见[运行与数据说明](docs/running.md)。停止本地服务可在启动终端按 Ctrl+C。

## 先找到修改边界

- **工作台与业务逻辑**　从[源码地图](docs/source-map.md)选对应功能，再读[仓库约定](AGENTS.md)和[组件地图](docs/current-status.md)。区分源码快照与桌面 worker。
- **算法和策略**　分别在 [Solver](https://github.com/tyRant-yun/AskSolver-Core) 或 [Bot](https://github.com/tyRant-yun/AskSolver-Bot) 维护。按[原生升级流程](docs/desktop-solver-upgrades.md)或[组件锁](components.lock.json)引入已核对的提交。
- **官网与文档**　中文和英文 README 同步发布信息。编辑 [site 生成器](scripts/site/)与 [llms.txt](llms.txt)，按下方命令刷新。`site/` 是对外发布目录，只保留允许公开的素材。

## 提交之前

按[验证指南](docs/validation.md)选择能覆盖改动的最小检查。单纯文档改动做静态核对。以下命令在仓库根目录运行，第一条仅在修改站点模板或索引时用于重新生成页面。

```powershell
node scripts/site/build.mjs
node scripts/check-release-site.mjs
py -3 scripts/docs-check.py
git diff --check
```

[任务记录索引](docs/task-packs/README.md)由 `node scripts/task-index.mjs` 生成。新增或重命名任务记录后刷新，使用 `node scripts/task-index.mjs --check` 检查漂移。

提交 PR 时写清用户遇到的问题、影响范围、已验证的路径和未验证项。请勿提交私人研究、牌谱、密钥、日志或构建目录。需要复现实验时先限定输出和预算，结束后清理临时产物并核对空间。

[产品交付](docs/product-delivery.md) · [Windows 打包](docs/product-release-baseline.md) · [官网发布](docs/site-release.md) · [问题反馈](https://github.com/tyRant-yun/AskSolver/issues/new/choose)

所有 PR 按 [PR 模板](.github/pull_request_template.md) 说明历史决策（Know Why）、实现复用及取舍（Know How）、相关证据和真实验收。小变更可简述，不得跳过与改动直接相关的历史性能/正确性保障。
