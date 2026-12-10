# 运行与使用

这是现行 HU 产品线的使用说明。旧版六人桌、SNG、训练策略和教学演示的操作记录见[历史运行快照](archive/2026-12-10-legacy-entrypoints/running.before-hu.md)，不用于启动或验收新版。

## 从源码运行

使用 Node.js 24。规则构建需要 Python；原生求解需要仓库指定的 Rust 工具链，Windows 需要 MSVC x64 和 Windows SDK。工作目录为产品 checkout；在已提供的安装包中不必重跑源码构建流程。

```powershell
npm ci
npm run rules:setup
npm run solver:build
npm run build
npm start
```

- 研究：<http://127.0.0.1:5174/solver/real>。需要真实结果时先配局面、双方范围和行动树，再保存输入并预检、开始分析。预检通过只代表可以建树，不等同于达到误差目标。
- 练习：<http://127.0.0.1:5174/play>。进行虚拟筹码 HU 对局；完局后可回看原手，并把选定的翻后行动送入研究。练习不自动解算，也不替原手猜补范围。
- `/solver`、`/legacy` 和历史 `/hands` 链接由产品保留兼容跳转；不要把旧静态原型、旧测试 URL 或开发服务器当成正式入口。

更新后如果仍看到旧界面，先核对正在提供页面的进程和 checkout，再按[接续记录](handoff-2026-12-09.md)重启正确服务。不要为这一问题覆盖源仓、清理历史牌谱或只复制某一个数据库文件。

## HU 研究本机资料与正式入口

私有翻前范围及历史固定解不随 Git 或安装包发放。已授权的本机资料按 [数据来源](data-sources.md) 与 [策略库配置](../config/strategy-library.json) 安装；没有这些资料仍可做自定义 HU 翻后研究。查看固定解和创建新输入是两条不同路径，前者不要重新开始解算。

Git 不备份业务数据。迁移前先停写，整体备份工作区的 journal、检查点、blobs、SQLite 及相关 WAL，验证后再迁移。开发与浏览器测试使用临时数据目录和独立端口；不要指向日常 5174 数据。参见[架构](architecture.md)、[验证](validation.md)和[Git 协作](git-workflow.md)。
