# 历史文档归档

## Windows 旧通道

[Riverline 0.2.0 发布检查](release-020.md) · [旧版模块增量实测](modular-updates.md) · [旧版更新与回退](windows-release-legacy.md) · [Policy v1 首发](../../desktop/policy-first-release.md) · [旧版发布分级](../release-impact-tiers.md) · [WebView2 启动](../desktop-startup.md) · [旧版升级验收](../desktop-sealed-practice-gate.md)

以上资料只用于追溯对应版本。现行 Windows 发行按 [DesktopV1 发布与回退流程](../windows-release-updates.md)执行。

## v0.1.0 正式版前的开发记录

[原有能力与限制](pre-0.1.0/current-status.md) · [原有计划、问题和待办](pre-0.1.0/development-plan.md) · [按主题查找任务](../task-packs/README.md)

## 早期演示和拆仓记录

整理日期：2026-11-27。当前能力见[当前状态](../current-status.md)，日常入口见[文档索引](../README.md)。归档保存历轮设计、交付、失败与旧指令，描述的是当时状态，不作为当前开发任务。

早期 Demo、教学、AF 和拆仓材料集中在[固定目录](https://github.com/tyRant-yun/riverline/blob/f5e16895c583f285c399d578e32e34d4925ffcc4/docs/archive/2026-11-27/README.md)与[原清单](https://github.com/tyRant-yun/riverline/blob/f5e16895c583f285c399d578e32e34d4925ffcc4/docs/archive/2026-11-27/manifest.json)。其中包含旧设计、功能验收、原视觉截图和当时的源码入口。旧文件可用 `git archive f5e1689 docs/archive/2026-11-27` 原样恢复。

旧入口中的历轮状态已从当前README/AGENTS/开发计划移出；正文只增加历史标识和调整相对链接，原始数值/事实不改写。数值证据JSON仍在原 `docs/solver/validation`，冻结输入、算法、许可原文与运行数据未清理。

## 练习界面静态原型

2026-11-28 的原型用于确认 HU 和 6-max 牌桌、操作区和响应式日志在四种视口和四种界面状态下如何排布。单 HTML 文件用手写牌局数据做布局对照，已批准的布局随后进入正式练习 UI。它没有为规则、会话、数值或运行效果提供验证；维护者现在在 `/play` 查看真实流程。交付边界与当时验收见[设计任务](../task-packs/practice-ui-design-2026-11-28.md)。

查看[固定提交上的原型](https://github.com/tyRant-yun/riverline/blob/483fd53794bab54869aa478d8d24d01945b1bd2a/docs/prototypes/practice-ui.html)。离线取回可执行 `git show 483fd53794bab54869aa478d8d24d01945b1bd2a:docs/prototypes/practice-ui.html | Set-Content -Encoding utf8 practice-ui.html`，再用浏览器打开并调整窗口宽度。旧文件路径的链接可改用该固定提交。

## 2026-12-08 Solver 布局样机

该样机验证 169 格矩阵、组合查看、范围比较及配置保存的交互布局。以手写示例对照桌面视口，实际产品已用正式研究页承接。示例不连接 Solver，牌局概率不用于求解和评估。[固定源码与复现入口](https://github.com/tyRant-yun/riverline/blob/f5e16895c583f285c399d578e32e34d4925ffcc4/docs/prototypes/solver-study-ui/README.md)。使用 `git archive f5e1689 docs/prototypes/solver-study-ui` 还原后，打开入口或在装有 Playwright Chromium 的环境运行 `node docs/prototypes/solver-study-ui/check.cjs`。Windows 本轮复验通过 1440×900 和 1280×800 两种视口，历史求解结果请从实际工作台定位。

## 2026-12-27 · 旧文档与原型退休

[首批退休清单与精确 Git 恢复索引](2026-12-27-retirement.md)列出 24 个固定文件和旧失败经验。当前活动树不再保留这些旧入口；历史内容仍可按原对象恢复。
