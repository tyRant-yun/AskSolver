# 练习结束界面精简

用户确认本轮仅调整界面：每手结束选择继续下一手或进入复盘。使用一个 Luna 子 Agent 限定交付，主 Agent 审阅集成。

## 能力与缺口

现有练习结束已提供下一手、复盘和牌桌切换，但还自动挂载完整 AutoReviewPanel、训练秀牌等手后分析。既有 /hands 复盘与研究导航可复用。本轮不改变自动记录、后台分析、Bot 或 Solver。

## 用户旅程与范围

练习完成一手 → 看结算 → 点击下一手继续，或进入 /hands 当前手复盘。结束态仅保留必要结算、场次信息与这两个主要操作，分析及训练秀牌保留在复盘页。SNG 结束/出局原语义保留，不提供无效下一手。

文件负责人：子 Agent 仅可编辑 src/modules/play/PlayPage.tsx，必要时 src/modules/play/Play.module.css；主 Agent 独占本文、集成与提交。不触碰正在开发的 analysis、runtime、共享合同和状态文件。不为统一风格重做整个牌桌。

## 主验收

小范围确认练习结束不渲染分析面板、两个操作仍连接原事件与路由，/hands 分析仍可用，SNG 终局保持原行为。采用轻量构建解析或已有小检查；若有可复用隔离浏览器环境，再走一条结束后操作旅程。不重跑全库 SHA、数值求解、全量测试，不写镜像实现测试。

## 交付记录

Luna 子 Agent 已完成，主 Agent 审阅差异：仅修改 PlayPage.tsx，结束结算保留下一手主按钮与进入复盘次按钮，移除牌桌切换第三按钮；AutoReviewPanel 与训练秀牌仅在 /hands 显示。原自动记录、后台分析、研究入口与 SNG 下一手/新开场逻辑未修改。

2026-12-08，Windows / E:/poker_coach：子 Agent 执行 npm run typecheck -- --pretty false 通过，文件 git diff --check 通过。Prettier 提示该文件格式差异，未扩大范围自动格式化。主 Agent 核对两个按钮仍使用原 create 与 /hands?hand 路由，分析区受 reviewMode 限制。未执行浏览器旅程，不将静态审阅描述为点击验收；未启动/重启服务、修改默认用户库或执行数值门。
