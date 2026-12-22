# Poker Coach 开发年表

2026 年 8 月 9 日至 12 月 12 日 · 15 个开发日 · 488 次提交（含 11 次合并）

这是独立教学原型的个人开发记录。它与本仓主分支的 Windows 产品没有代码或版本继承关系。

[浏览提交图](https://github.com/tyRant-yun/riverline/commits/archive/poker-coach/) · [返回产品主分支](https://github.com/tyRant-yun/riverline/tree/main)

## 开发历程

| 日期 | 当天提交 | 工作摘录 |
| --- | ---: | --- |
| [2026-08-09](#2026-08-09) | 1 | 领域模型与 PokerKit 适配 |
| [2026-08-10](#2026-08-10) | 81 | 局面分析与教学流程 |
| [2026-08-11](#2026-08-11) | 44 | 翻前策略和范围建模 |
| [2026-08-12](#2026-08-12) | 93 | 牌局模拟器与会话管理 |
| [2026-08-13](#2026-08-13) | 1 | 模拟器 R7 快照 |
| [2026-08-20](#2026-08-20) | 79 | 组合级范围和隐私检查 |
| [2026-08-21](#2026-08-21) | 2 | 合并开发分支 |
| [2026-08-22](#2026-08-22) | 73 | 范围展示与理论基准 |
| [2026-08-24](#2026-08-24) | 11 | 牌桌布局和状态流转 |
| [2026-08-25](#2026-08-25) | 17 | 手后复盘与证据记录 |
| [2026-08-26](#2026-08-26) | 45 | 复盘数据校验 |
| [2026-08-27](#2026-08-27) | 26 | 河牌复盘与持久化 |
| [2026-08-28](#2026-08-28) | 13 | 范围快照和求解器接入 |
| [2026-12-11](#2026-12-11) | 1 | 独立项目定位说明 |
| [2026-12-12](#2026-12-12) | 1 | 归档前最后一次合并 |

## 原项目版本

原项目的两个标签只在这里标注，保留它们各自的原提交编号。

- v0.1.0 · 2026-08-10 · `b757532af630f1abcb165f26d902ac69590d646b`
- v0.2.0 · 2026-08-22 · `205ccf3cc663b46f7f3db6309f9b3e5216db8b75`

## 查阅说明

下面按原作者日期列出全部记录。归档分支保留原始父子关系和时间，邮箱统一为 GitHub 隐私地址。标题中的旧仓 PR 编号已标记。每次提交说明里的 `Archived-source` 可与原仓对应。移除文件快照后，归档提交的 Git 编号会变化。

原始代码与版本附件留在私有只读仓库。此分支只含开发记录。

## 2026-08-09

<details>
<summary>展开 1 次提交</summary>

| 本地时间 | 原提交 | 主题 |
| --- | --- | --- |
| 22:36:18 | `fee8082d7618` | feat: establish domain contracts and PokerKit adapter |

</details>

## 2026-08-10

<details>
<summary>展开 81 次提交</summary>

| 本地时间 | 原提交 | 主题 |
| --- | --- | --- |
| 00:03:38 | `5e9ccf4a12ae` | feat: add analysis API and local coaching slice |
| 13:26:36 | `007b8c4c4eeb` | docs: record engineering baseline, ADRs, and ops boundaries |
| 13:26:38 | `39d3af391377` | feat(domain): harden scenario and teaching contracts |
| 13:26:41 | `ddef1adf1015` | feat(rules): strengthen replay invariants and settlement checks |
| 13:26:44 | `1968f9a2f527` | feat(analysis): strategy match on analysis result and range dead cards |
| 13:26:53 | `e0666c210da6` | feat(api): scenario history, async analysis jobs, strategy and learning routes |
| 13:26:59 | `3d29ecc95ebe` | feat(persistence): SQLite history, revisions, learning records and PostgreSQL store |
| 13:27:03 | `8f248cb9a77b` | feat(strategy): curated catalog with match-level frequency boundary |
| 13:27:06 | `55a9a83664a1` | feat(coach): evidence-bound local teacher and read-only tool gateway |
| 13:27:11 | `a3a333cde1db` | feat(learning): mistake tags, learning profiles and validated practice |
| 13:27:24 | `2bf3fefbb913` | feat(frontend): scenario editor with ranges, analysis, and Playwright e2e |
| 13:32:12 | `8c31251549f5` | feat(persistence): live PostgreSQL deployment regression |
| 13:42:59 | `868cdf0eb103` | feat(jobs): Redis analysis queue with cross-process cancellation |
| 13:49:23 | `dcec2a2e483f` | feat(coach): external model teacher with evidence and legality boundaries |
| 13:50:12 | `6d924624574c` | test(persistence): silence deprecation warning in live PostgreSQL suite |
| 14:05:13 | `8d9ed83901c6` | perf(analysis): direct cached 7-card evaluator and integer MC fast path |
| 14:05:19 | `6723d9671fcc` | chore(test): make root pytest.ini the single pytest configuration |
| 14:05:19 | `caaf1d4a17d2` | chore(dev): unify Python 3.13 invocation for local run and E2E |
| 14:05:23 | `b9d8b2751467` | feat(persistence): connection-pooled PostgreSQL store |
| 14:05:28 | `7cfb9a5e703a` | feat(db): Alembic migration scaffolding with baseline migration |
| 14:05:28 | `728ece15ee17` | ci: add GitHub Actions workflow |
| 14:05:32 | `61588db3afd5` | deploy: docker compose stack with API, worker, PostgreSQL and Redis |
| 14:26:27 | `782ca4069e6d` | docs(solver): technical evaluation and solver-backed data import spec |
| 14:37:10 | `5516fc3767c8` | feat(config): load .env at startup with .env.example and test isolation |
| 14:40:20 | `1b52223e274e` | docs(license): record relaxed reuse boundary for the non-commercial project |
| 14:44:58 | `bed8eac40222` | docs(solver): integration design review with postflop-solver sidecar |
| 14:59:39 | `3b975104d022` | docs(solver): phase-1 spike report with postflop-solver sidecar results |
| 15:34:01 | `1484a3884306` | feat(solver): adapter layer with spot mapping, result validation and cache |
| 15:36:38 | `213cce0f3402` | feat(solver): async solve jobs with cooperative cancellation (phase 3) |
| 15:40:11 | `e71b2bf52da7` | feat(solver): strategy analyzer, solver evidence and artifact conversion (phase 4) |
| 15:41:04 | `e85a1b10b4e6` | test(agent): include get_solver_analysis in the gateway tool contract |
| 15:42:17 | `fc6906dcb655` | feat(solver): solve cache wiring and pre-solver (phase 5) |
| 15:42:34 | `a124ac3df689` | docs(solver): mark implementation phases 2-5 complete |
| 15:42:47 | `bc2fbe458286` | chore(tooling): save hermes verify manifest with detached compose start |
| 16:26:06 | `59fad9afa0f6` | feat(solver): solve job API routes (submit/query/cancel) |
| 16:26:06 | `e755320d97eb` | fix(solver): stdin transport for the sidecar across Windows daemon boundary |
| 16:26:07 | `45e7978fd86e` | feat(web): deployable static frontend behind nginx |
| 16:26:07 | `36f1a3cf3b11` | feat(web): teaching panel fixes and solver strategy panel |
| 16:26:07 | `b757532af630` | docs(ops): backup/restore runbook and BYO-key CORS spike conclusions |
| 16:35:24 | `d1ceafcf3a3e` | fix(ci): declare setuptools package scope for editable install |
| 16:37:43 | `14f0e2ae1b89` | fix(ci): portable backend command for the Playwright web server |
| 17:06:37 | `c3c9b9f5c691` | feat(web): Frontend V2 phase F1 - component architecture split |
| 17:20:47 | `d91f6e0b0fef` | feat(web): Frontend V2 phase F2 - poker workspace layout |
| 17:48:41 | `c97315e28aa2` | feat(web): Frontend V2 phase F3 - solver experience |
| 17:58:02 | `ed3e4e9f1877` | feat(web): Frontend V2 phase F4 - seat readiness + component tests |
| 18:04:33 | `108d36bc6be1` | chore(verify): make the workspace verify recipe pass on this machine |
| 18:16:34 | `2b4eb3afa164` | feat(backend): Phase 8A - schema v2 (2-8 seats, seat-based fields, position derivation) |
| 18:29:46 | `2043e336dedc` | feat(backend): Phase 8B - PokerKit multiplayer replay (2-8 seats) |
| 18:47:37 | `27435fccb645` | feat(backend): Phase 8C - multiway analysis (equityBySeat, pot odds, active players) |
| 18:57:59 | `6ef18d0d850a` | chore(verify): clear PYTHONPATH with quoted set form in the recipe |
| 19:12:54 | `05c3cb4002df` | feat(backend): Phase 8D - 8-max preflop knowledge (RFI/defend/vs-3bet) |
| 19:12:55 | `3898f50f3651` | feat(backend): Phase 8E - HU solver bridge (two active players at a multiway table) |
| 19:14:31 | `cd6df96ee0c3` | chore(frontend): regenerate next-env.d.ts for the production types path |
| 19:28:25 | `79bff76c4bd9` | fix(backend): derive the domain street from the dealt board, not PokerKit's street_index |
| 19:43:17 | `a56e5db2dbad` | feat(web): 52-card picker, review mode (hero-only hand), brighter theme, user guide |
| 20:21:55 | `6ea34985644e` | feat: a brand-new hand as the default start (blinds only) + test-infra hardening |
| 20:41:32 | `81cdba6d84b8` | docs: add PROJECT_STATE.md (phase status, baselines, constraints, runbook) |
| 20:53:38 | `e0c29086d3e2` | fix(analysis): correct weighted multiway Monte Carlo sampling |
| 20:59:30 | `cc016578210e` | fix(web): align fresh-hand and multiway analysis contracts |
| 21:01:50 | `80db6b959ab3` | fix(solver): resolve HU bridge ranges from active seats (Schema v2) |
| 21:03:04 | `752272742105` | fix(schema): tighten 8-max seat and hole-card validation |
| 21:03:16 | `7b4a2a5da89a` | ci(frontend): run vitest in GitHub Actions |
| 21:04:13 | `79a84376667b` | refactor(web): extract the seat view-model builder |
| 21:08:42 | `2a7a6944f13a` | docs: update PROJECT_STATE.md with closure baselines and contracts |
| 21:33:19 | `e2e5c59cd5e0` | fix(closure): refresh state on load, harden solve gate, surface spot assumptions, fix split-tie SE |
| 22:02:03 | `6903fe8a9e69` | fix(web): preserve solver spot metadata across polling |
| 22:02:13 | `97e518b5875f` | refactor(web): polish Hand Lab hierarchy, BB units, board slots, range/history/analyze |
| 22:29:45 | `96da82b775de` | fix(web): let the workspace shell fill wide viewports |
| 22:42:02 | `d346959522be` | fix(web): keep the left rail clear of the table |
| 22:53:50 | `32073a9eec21` | fix(analysis): analyze completed hands with one active player |
| 23:04:13 | `eba946f48b99` | docs: update PROJECT_STATE.md with UI-P1 polish and completed-hand fix |
| 23:27:58 | `5fee982fd831` | feat(range): add combo-level belief domain and Bayesian updates |
| 23:28:02 | `7bd27cdb254a` | feat(range): add policy providers and solver strategy adapter |
| 23:28:05 | `409f8229240b` | test(range): cover Bayesian updates, traces, aggregation, solver adapter, off-tree mapping |
| 23:36:22 | `2a76c3543bc0` | feat(range): expose belief snapshots and 169 aggregation via API |
| 23:38:19 | `c1f473e3177d` | fix(coach): tolerate model shape drift in external teaching responses |
| 23:38:19 | `694faa294f5f` | feat(deploy): enable the external teaching agent in compose and raise LLM timeout |
| 23:43:43 | `09c386b980cf` | fix(range): label snapshots with the matched policy action |
| 23:43:43 | `7e09eaa43ce1` | feat(web): add prior current delta range views |
| 23:44:25 | `a662fe4dbeaf` | docs: update PROJECT_STATE.md with Range Belief Engine V1 |
| 23:46:01 | `7631328b687d` | Merge remote-tracking branch 'origin/main' into fix/teaching-agent |

</details>

## 2026-08-11

<details>
<summary>展开 44 次提交</summary>

| 本地时间 | 原提交 | 主题 |
| --- | --- | --- |
| 11:47:45 | `2b3e74863ce8` | fix(range): ground solver belief artifacts |
| 16:43:03 | `c1b85e3b8e65` | feat(range): add exact 8max preflop policy |
| 17:14:47 | `68302c659985` | docs: link hand review workbench plans |
| 17:17:16 | `5fcd6e4d1299` | docs: plan hand review workbench |
| 17:18:11 | `766c90ce0f5c` | feat(frontend): add decision review list shell |
| 17:18:58 | `54f2b2d03887` | feat(review): build time-correct decision snapshots |
| 17:24:40 | `8482a2fc955e` | feat(frontend): add action timeline range belief refresh |
| 17:31:53 | `842a24ab194b` | fix(frontend): map review solver status tones |
| 17:32:09 | `9d25e81f2268` | test(review): assert all-in hand settlement |
| 17:38:15 | `5fd22059118b` | docs: add hand review execution ledger |
| 17:40:34 | `7231bf1e3374` | fix(frontend): project selected action before analysis |
| 17:43:24 | `8a2e770875b1` | docs: record batch one acceptance |
| 17:44:59 | `45bb52efd069` | docs: start hand review batch two |
| 17:52:59 | `3e358b028466` | feat(review): add deterministic hand review API |
| 17:56:15 | `7b9be05290e2` | feat(frontend): scope solver jobs to actions |
| 17:59:34 | `9b0fc064679f` | docs: require explicit task callbacks |
| 18:01:33 | `a16a76d6fd7a` | docs: start solver assessment batch |
| 18:05:49 | `e7d67a5ed017` | feat(frontend): connect hand review api contract |
| 18:08:46 | `c8f91ca16f2c` | docs: record frontend review api integration |
| 18:09:31 | `c19ab73ad665` | feat(review): add grounded solver assessments |
| 18:13:01 | `5caf6a2ea84b` | docs: advance hand review teaching batch |
| 18:19:06 | `6fbf6709432c` | feat(review): add whole-hand teaching orchestration |
| 18:23:07 | `3a996096d96f` | feat(frontend): present solver divergence assessments |
| 18:25:30 | `a2a87de2b1b9` | docs: record teaching and divergence batch |
| 18:40:46 | `89842f0cebe9` | feat(frontend): integrate whole-hand review workbench |
| 18:43:25 | `3af11cae45c7` | docs: start final hand review acceptance |
| 18:50:03 | `a604cb202def` | docs: close hand review workbench documentation |
| 19:03:27 | `b3f3a50dcfb7` | test(frontend): cover whole-hand review workflow |
| 19:08:15 | `dd24dfbc7662` | docs: finalize hand review acceptance |
| 20:33:06 | `310cb2a98896` | test: establish product capability audit |
| 20:39:27 | `73c5f30b03e0` | audit: trace agent teaching wiring |
| 20:47:02 | `a4d1516df63a` | audit: add range and table coverage evidence |
| 20:51:41 | `0055d247e738` | docs: record product capability audit |
| 21:04:43 | `ec61bc9eb9fd` | docs: plan product capability remediation |
| 21:06:02 | `a03bc98032df` | docs: start remediation batch A |
| 21:26:18 | `eb1ba3cb2254` | feat(frontend): add multi-seat scenario editor |
| 21:30:19 | `e0aa99eb977b` | feat: add curated HU preflop range policy |
| 21:49:26 | `5e05fc7e3713` | docs: close remediation batch A |
| 21:50:57 | `fdd646ef7acb` | docs: start remediation RM-03 |
| 21:59:47 | `e71ec37da6ff` | feat(review): add grounded range updates |
| 22:01:22 | `bf7a69bbecfa` | docs: close remediation RM-03 |
| 22:02:16 | `4acd243215fe` | docs: start remediation RM-04 |
| 22:11:27 | `c7ea622e585d` | feat(review): wire configured teacher per decision |
| 22:12:53 | `5710c63de51c` | docs: close remediation RM-04 |

</details>

## 2026-08-12

<details>
<summary>展开 93 次提交</summary>

| 本地时间 | 原提交 | 主题 |
| --- | --- | --- |
| 08:20:44 | `71acce722e83` | docs: establish simulator refactor product baseline |
| 09:20:17 | `b0f13e34c394` | feat(simulator): establish F0 foundation |
| 09:55:36 | `53d99c3c9f51` | docs(orchestration): add handoff ledger governance |
| 09:57:42 | `8dde576a0818` | docs(orchestration): accept F0 delivery |
| 09:59:29 | `16c701321277` | docs(orchestration): start F1-01 |
| 10:09:30 | `3492a689bdd7` | feat(simulator): add authoritative session seam |
| 10:11:20 | `aa2afc2b0a23` | docs(orchestration): hand off F1-01 |
| 10:21:46 | `6840ed5a5488` | docs(orchestration): accept F1-01 delivery |
| 10:23:26 | `d6a8c61846e2` | docs(orchestration): start F1-02 |
| 10:43:37 | `bd8de22a5f6c` | feat(simulator): add durable hand event append |
| 10:45:28 | `f94a320e49f2` | docs(orchestration): hand off F1-02 |
| 10:52:53 | `91fb7f08d760` | docs(orchestration): accept F1-02 delivery |
| 10:54:21 | `127543f0427d` | docs(orchestration): start F1-03 |
| 11:27:34 | `acc1e88f2406` | feat(simulator): add PokerKit game orchestrator |
| 11:29:59 | `ece13c1e2c2a` | docs(orchestration): hand off F1-03 |
| 11:45:36 | `b4ad8e3b030b` | docs(orchestration): return F1-03 for review fixes |
| 12:00:51 | `293a5418da0a` | fix(simulator): harden F1-03 recovery invariants |
| 12:03:37 | `903a8fbf0695` | docs(orchestration): revise F1-03 handoff |
| 12:09:04 | `2210e2534087` | docs(orchestration): authorize F1-03 seat mapping |
| 12:20:29 | `b9ce4c72aad2` | feat(simulator): support sparse hand participants |
| 12:22:15 | `f8b469df6d44` | docs(orchestration): complete F1-03 handoff |
| 12:40:48 | `9353fcd735ad` | docs(orchestration): accept F1-03 delivery |
| 12:42:55 | `303d2548b746` | docs(orchestration): start F1-04 |
| 13:11:01 | `ff90f30c2a4e` | feat(simulator): add projection and outbox recovery |
| 13:14:26 | `8b472da0d71c` | docs(orchestration): hand off F1-04 |
| 13:32:29 | `cde677b1c487` | docs(orchestration): return F1-04 for review fixes |
| 13:33:57 | `60917708a953` | docs(orchestration): prioritize MVP delivery |
| 13:45:50 | `cbf16c1d511a` | fix(simulator): harden F1-04 recovery contracts |
| 13:47:28 | `0db95eccaad9` | docs(orchestration): revise F1-04 handoff |
| 13:55:26 | `d18d8b8aa849` | docs(orchestration): record F1-04 lease review |
| 14:04:01 | `060b94823af0` | fix(simulator): validate outbox leases at storage time |
| 14:05:48 | `f3890279b0fd` | docs(orchestration): revise F1-04 handoff |
| 14:10:15 | `e70e85e80724` | docs(orchestration): accept F1-04 delivery |
| 14:11:36 | `177b17911089` | docs(orchestration): start F1-06 MVP bridge |
| 14:23:05 | `cb8f68d6fd9f` | feat(simulator): bridge authoritative hands to Hand Lab |
| 14:24:36 | `6cb99530b4af` | docs(orchestration): add F1-06 handoff |
| 14:39:53 | `77acbe51bef1` | docs(orchestration): queue F1-06 acceptance |
| 14:40:05 | `6dcd26b7db2e` | docs(orchestration): correct F1-06 worker thread |
| 14:58:14 | `0780d2d960dc` | docs(orchestration): accept F1-06 delivery |
| 14:59:23 | `1aaf6508fbe6` | docs(orchestration): start F1-05 PHH adapter |
| 15:10:38 | `76eaed9b2be5` | feat(simulator): add PHH exchange adapter |
| 15:11:12 | `e154acd4d7d4` | docs(orchestration): hand off F1-05 |
| 15:23:28 | `b651c21b2254` | docs(orchestration): record F1-05 review blockers |
| 15:25:53 | `bafa106594f0` | fix(simulator): protect PHH privacy and settlement |
| 15:26:48 | `71c8ea0d5cfe` | docs(orchestration): update F1-05 handoff |
| 15:28:07 | `218abd8ea942` | docs(orchestration): adopt MVP fast path |
| 15:29:53 | `8f3501c2c5ac` | docs(orchestration): accept F1-05 delivery |
| 15:31:19 | `1601c49340ea` | docs(orchestration): start F1-07 exit gate |
| 15:32:09 | `18c823da7a2d` | docs: streamline hybrid shell workflow |
| 15:32:57 | `3803ae6bd91a` | docs: use host Python for worktree tests |
| 15:34:41 | `aafae5addb4a` | docs(orchestration): start F2-01 bot slice |
| 15:36:57 | `4eb47c5aeb7a` | feat: add deterministic bot profiles |
| 15:37:26 | `6c0f05731fdc` | docs: hand off F2-01 bot providers |
| 15:45:38 | `66a53ac3320c` | feat(simulator): close F1 recovery and soak gate |
| 15:48:07 | `83a6331bd14b` | docs: correct F2-01 handoff thread id |
| 15:48:43 | `6d94bb405fb8` | docs(orchestration): accept F2-01 bot providers |
| 15:48:50 | `e6641cca36a4` | docs(orchestration): hand off F1-07 |
| 16:05:43 | `aa876bc7979e` | docs(orchestration): track F1 fix and F3 L0 slice |
| 16:06:29 | `3e93058e59fc` | fix(simulator): require durable completion for recovery |
| 16:08:06 | `5002f3db2f54` | docs(orchestration): update F1-07 recovery fix handoff |
| 16:09:51 | `dd7757e80e10` | docs(orchestration): accept F1 recovery exit |
| 16:10:01 | `21a757453afc` | feat(simulator): add L0 formula advisor |
| 16:10:38 | `742ab7afd060` | docs(orchestration): add F3-03 handoff |
| 16:11:01 | `7276600ebcc4` | docs(orchestration): start continuous table API |
| 16:11:40 | `fa066935fc97` | docs(orchestration): correct F3-03 thread id |
| 16:12:24 | `a5c2e2bf1fde` | docs(orchestration): accept F3 formula advisor |
| 16:13:32 | `d6d572069c76` | docs(orchestration): start session stats projection |
| 16:15:47 | `f0ab3c8d4663` | docs: establish canonical agent execution rules |
| 16:19:27 | `0d0a734c7505` | feat(simulator): add rebuildable session stats projection |
| 16:20:10 | `07664ebec501` | docs(orchestration): hand off F4-01 session stats |
| 16:22:52 | `075dfe0cc6fb` | feat: add continuous table API slice |
| 16:23:59 | `7d452342b55a` | docs: refine agent load acknowledgement |
| 16:24:12 | `de607dfd021b` | docs: hand off F2-04 continuous table API |
| 16:26:05 | `f9829b9f44d4` | docs(orchestration): accept session stats projection |
| 16:27:13 | `61b28b37f9d6` | docs(orchestration): start range belief priors |
| 16:30:23 | `5e0d1bf5ee1c` | feat(ranges): add six-max seat priors |
| 16:31:26 | `c3ffe938ec46` | docs(orchestration): hand off F3-01 |
| 16:37:03 | `94e7cd34ace5` | docs(orchestration): record F2 stack projection fix |
| 16:37:50 | `d33a350a98bf` | fix: project active hand stacks from replay |
| 16:38:27 | `370b46b7ee26` | docs: update F2-04 handoff for stack fix |
| 16:42:28 | `d4866382a607` | docs(orchestration): correct F3-01 thread id |
| 16:43:49 | `82c01ae7111d` | docs(orchestration): accept table API and seat priors |
| 16:44:57 | `462493d966ab` | docs(orchestration): continue F2 and F3 workers |
| 16:47:04 | `f4224300a123` | feat(ranges): consume public events for beliefs |
| 16:47:33 | `05c125f9d209` | docs(orchestration): hand off F3-02 |
| 16:51:33 | `00b9a9c0a97e` | feat: add continuous table polling UI |
| 16:52:20 | `99ddb08d96a8` | docs: hand off F2-06 polling table UI |
| 16:57:46 | `5c6bf3bfc706` | docs(orchestration): accept table UI and event beliefs |
| 16:58:25 | `1a5c57624e41` | docs(orchestration): start final table smoke |
| 17:09:01 | `0ada74119f1f` | docs(orchestration): start GitHub release cleanup |
| 17:12:04 | `29d3069e8168` | docs: refresh simulator release status |
| 17:12:31 | `bf61a16fd4e8` | docs(orchestration): record publish handoff |
| 17:45:29 | `e1da40741ac4` | Merge legacy PR 1 |

</details>

## 2026-08-13

<details>
<summary>展开 1 次提交</summary>

| 本地时间 | 原提交 | 主题 |
| --- | --- | --- |
| 17:49:29 | `b835b01b18c2` | Riverline observable poker simulator — R7 source snapshot (legacy PR 2) |

</details>

## 2026-08-20

<details>
<summary>展开 79 次提交</summary>

| 本地时间 | 原提交 | 主题 |
| --- | --- | --- |
| 15:23:14 | `3f5131cac818` | docs(governance): add model routing and delegation rules |
| 15:24:19 | `f7156f1b133f` | docs(orchestration): start R7 final MVP |
| 15:26:42 | `85e1b52ddd63` | docs(research): close R7 evaluator spike |
| 15:40:08 | `9593d39cf965` | feat(range): deliver combo-level range v2 |
| 15:41:23 | `8ff8c1b3bbfc` | docs(handoff): record R7-04 delivery |
| 15:51:44 | `ca1e984c3876` | docs(review): record R7-04R findings |
| 15:59:15 | `d2440ac302fb` | fix(range): address R7-04 privacy review P1s |
| 16:00:29 | `6695d7bb628a` | docs(handoff): update R7-04 P1 fixes |
| 16:06:53 | `73e39b8a5802` | docs(review): record R7-04R re-review |
| 16:25:50 | `a2b468d147ea` | fix(range): isolate caches and verify replay latency |
| 16:26:54 | `7f07cdde0fb5` | docs(handoff): record final R7-04 cache fixes |
| 16:41:02 | `b8e889eb9edc` | docs(review): pass final R7-04R review |
| 16:42:12 | `11240329d8a2` | docs(orchestration): accept R7 Range V2 |
| 16:57:44 | `54759b565e93` | feat(solver): deliver range-aware fast EV L1.5 |
| 16:58:56 | `8cbea5c0854d` | test(solver): use independent river equity oracle |
| 17:00:19 | `608c24c8c765` | docs(orchestration): hand off R7-05 |
| 17:12:31 | `27ebf286585c` | docs(review): fail R7-05 solver review |
| 17:20:01 | `58784e959dba` | fix(solver): close R7-05 review P1s |
| 17:21:17 | `cc0dd32595af` | docs(orchestration): update R7-05 review handoff |
| 17:27:39 | `eeadff2eb4fd` | docs(review): re-review R7-05 solver fixes |
| 17:32:12 | `cd4619a73906` | fix(solver): preserve conditional joint weights |
| 17:33:13 | `be9fd55c81c3` | docs(orchestration): finalize R7-05 sampling handoff |
| 17:37:14 | `b0f8a52218b9` | docs(review): pass final R7-05 solver review |
| 17:38:30 | `cc13953a9c04` | docs(orchestration): accept R7 Solver L1.5 |
| 17:54:52 | `65dbcefe788d` | feat(table): integrate range v2 and solver l15 |
| 17:55:43 | `c877575d0ef0` | docs(handoff): record r7-07 integration status |
| 18:00:25 | `a073dafdfc19` | fix(table): release hero controls after bot transition |
| 18:00:50 | `1660a3272407` | docs(handoff): complete r7-07 playback fix |
| 18:02:30 | `e8e2177b8e1f` | docs(handoff): clarify r7-07 final evidence |
| 18:04:57 | `adcf2eb65eef` | docs(orchestration):accept-R7-integration |
| 18:17:15 | `2b512812edcd` | docs(release): record r7 final mvp acceptance |
| 18:18:37 | `4d7fc5263ea3` | docs(handoff): record r7-08 release gate |
| 18:19:58 | `888e8e82a2f2` | docs(orchestration):accept-R7-final-MVP |
| 18:21:58 | `24e6ef66b59b` | Merge legacy PR 3 |
| 18:38:23 | `08d4f0636670` | perf(range): reuse immutable replay projections |
| 18:38:58 | `d12cb83d2d43` | docs(release): record r7 ci performance follow-up |
| 18:40:30 | `7483eb3ea51d` | docs(release): hold source readiness for ci rerun |
| 18:41:23 | `54a7c4924b70` | docs(release): supersede local skip evidence with ci |
| 18:41:45 | `ec33d75233e5` | docs(handoff): record r7 ci cache fix |
| 18:53:48 | `e25945eba633` | test(e2e): align ci with current product surface |
| 18:56:37 | `849da3785b2e` | docs(release): record current e2e ci gate |
| 18:57:45 | `d9563cac1116` | docs(handoff): record r7 e2e ci follow-up |
| 19:05:06 | `8aa79090a4d6` | fix(solver): preserve a cold-start sample window |
| 19:06:42 | `7f945a100568` | docs(release): record solver cold-start ci fix |
| 19:08:10 | `0c2f0a7884c7` | docs(handoff): record solver ci follow-up |
| 19:17:08 | `e8101d1bd6b1` | docs(release): mark r7 source mvp ready |
| 19:17:52 | `6cbdbb40188e` | docs(handoff): close r7 source release gate |
| 19:19:03 | `23398f761227` | docs(orchestration):close-R7-source-MVP |
| 19:21:34 | `7db47e54fb37` | Merge legacy PR 4 |
| 19:43:06 | `a58cb71eb12c` | fix: make local launcher fail fast on frontend errors |
| 19:43:34 | `f7b063ca30fd` | docs: record local startup recovery handoff |
| 19:50:38 | `055e254e49d8` | docs(orchestration):accept-local-startup-recovery |
| 19:54:15 | `72696f5b7644` | Merge legacy PR 5 |
| 19:59:18 | `6407d3a94c72` | docs(plan):define-R8-decision-cockpit-UX |
| 20:01:25 | `ac72e2d480da` | docs(plan):add-bot-action-narrative |
| 20:04:39 | `252e47786517` | docs(orchestration):start-R8-decision-UX |
| 20:14:43 | `708cc621befc` | feat: add decision reconciliation contract |
| 20:15:18 | `b870a3199115` | docs: add R8-03 handoff |
| 20:18:24 | `e993605b2777` | feat: add decision cockpit and bot narrative |
| 20:19:02 | `3d2081b24bf7` | docs: hand off r8 decision cockpit |
| 20:20:13 | `0c2197922b94` | docs(orchestration):advance-R8-range-and-sizing |
| 20:28:51 | `0ac980f88c67` | feat: add range explorer |
| 20:29:22 | `96ef5da60729` | docs: add R8-02 handoff |
| 20:33:01 | `69c4e16a7b93` | feat(solver): calibrate sizing recommendations |
| 20:34:15 | `b67e543a4f88` | docs(handoff): record R8-04 delivery |
| 20:37:08 | `671caa6f0850` | docs(orchestration): start r8 product evaluation |
| 20:48:19 | `9a69c12437b7` | feat(table): integrate decision reconciliation cockpit |
| 20:49:50 | `c55ed95f4de4` | docs(handoff): record R8-05 delivery |
| 21:02:46 | `9e1db6a7fd55` | fix(table): preserve calibrated decision playback |
| 21:03:22 | `41a94abc0d56` | docs(handoff): revise R8-05 evaluation |
| 21:05:50 | `a1799c55a3b9` | fix(table): retain reduced-motion action dwell |
| 21:06:14 | `f5a578eb2a35` | docs(handoff): record reduced-motion repair |
| 21:07:30 | `7ccbc2d43e8f` | docs(orchestration): enter r8 release gate |
| 21:26:48 | `82cde45027bb` | fix(release): close R8 product gate gaps |
| 21:29:15 | `6e9322912828` | docs(release): record R8 source gate |
| 21:30:32 | `27f7e6ad45a1` | docs(orchestration): hand off R8 release gate |
| 22:17:52 | `1e6dee37e59d` | fix(deps): upgrade Next security baseline |
| 22:21:24 | `593294b0a5ad` | docs(release): record R8 security follow-up |
| 22:25:26 | `e432e247eda3` | docs(orchestration): update R8 release handoff |

</details>

## 2026-08-21

<details>
<summary>展开 2 次提交</summary>

| 本地时间 | 原提交 | 主题 |
| --- | --- | --- |
| 00:03:17 | `1dac59fb0e9e` | docs(release): accept R8 source release gate |
| 00:05:52 | `0bc62e8ee818` | Merge legacy PR 6 |

</details>

## 2026-08-22

<details>
<summary>展开 73 次提交</summary>

| 本地时间 | 原提交 | 主题 |
| --- | --- | --- |
| 11:03:37 | `f5484d9288b6` | docs: add R9 theory engine plan |
| 11:04:10 | `837095e4c2cd` | docs: add R9 plan handoff |
| 11:05:55 | `a8256a3ff4f2` | docs(orchestration): start r9 theory engine |
| 11:12:14 | `d6bfadcaf0f0` | feat(range): clarify explorer visual semantics |
| 11:12:57 | `31db0ada94e0` | docs(handoff): record R9-01 delivery |
| 11:18:58 | `ccbe84e407f4` | feat(theory): add canonical benchmark harness |
| 11:19:51 | `21ef6f878ee7` | docs(handoff): record R9-00 benchmark delivery |
| 11:21:21 | `d11bd4eeecca` | docs(orchestration): advance r9 policy and solver |
| 11:32:08 | `839174e85b4f` | feat(theory): add verified preflop policy bot |
| 11:32:14 | `760346a47fce` | feat(theory): add bounded HU river CFR solver |
| 11:32:53 | `5db4198bf5d3` | docs(orchestration): hand off R9-04 solver |
| 11:33:21 | `6dd35d4318a1` | docs(orchestration): hand off R9-02 |
| 11:34:23 | `2dbeb6350830` | docs(orchestration): advance r9 range and explainer |
| 11:43:58 | `2ae71f1b3aaa` | feat(theory): add unified recommendation explainer |
| 11:44:34 | `0cb7d25f9910` | docs(orchestration): hand off R9-05 theory explainer |
| 11:47:34 | `4546a4ddc152` | feat(ranges): use policy artifact for preflop beliefs |
| 11:48:19 | `883440f282d6` | docs(orchestration): hand off R9-03 range policy |
| 11:49:50 | `accd318ce6dd` | docs(orchestration): start r9 product integration |
| 12:04:51 | `a6d0d6f7c72f` | feat(table): integrate unified theory training |
| 12:05:54 | `8d721e7477b0` | docs(handoff): record R9-06 integration status |
| 12:09:40 | `802b269a0a6f` | feat(theory): project public HU river ranges for L2 |
| 12:10:19 | `7ba15f868863` | docs(handoff): complete R9-06 L2 repair |
| 12:14:54 | `cd6b374b4313` | test(r9): record integration evidence |
| 12:16:16 | `38e60325629e` | docs(orchestration): enter r9 final audit |
| 12:26:32 | `e1c8ace8eceb` | docs(orchestration): start r9 audit repairs |
| 12:31:09 | `47bc64388c51` | fix(theory): gate verified policy provider |
| 12:31:43 | `6d906cdeaa77` | docs(orchestration): hand off R9-FIX-A |
| 12:32:28 | `d7cd2a05d79b` | fix(theory): preserve product evidence semantics |
| 12:32:59 | `bfe9518604cd` | docs(handoff): record R9-FIX-C |
| 12:34:50 | `8c5f4d1bdc28` | fix(theory): bind L2 policy to hero infoset |
| 12:35:24 | `1f4d6bb22dd1` | docs(orchestration): hand off R9-FIX-B |
| 12:41:05 | `50a9f550871c` | fix(theory): bind live l2 to hero infoset |
| 12:41:43 | `34c87b32da7c` | docs: hand off r9 fix d |
| 12:52:09 | `f093f7e672f6` | fix: gate theory release through live providers |
| 12:52:42 | `50eb9a8f8038` | docs: hand off r9 fix e |
| 12:56:37 | `ba4e58afa267` | fix: preserve honest theory degradation |
| 12:57:32 | `b4d11bde244a` | docs: hand off r9 fix f |
| 13:00:01 | `43c86de1b6ba` | fix: complete theory provider release gate |
| 13:00:51 | `bcedde14bbc8` | docs: hand off r9 fix e2 |
| 13:04:50 | `87b1381478c5` | docs:r9-release-gate |
| 13:09:26 | `3567a45acc3b` | test: align theory fallback contract |
| 13:09:52 | `848593180526` | docs: hand off r9 fix g |
| 13:25:39 | `d21eddce39a1` | test: reuse one event loop for policy sampling |
| 13:26:17 | `12c3dba66f2b` | docs: hand off r9 fix h |
| 13:39:55 | `d01fb7e84370` | test: align e2e truth-source assertions |
| 13:40:33 | `f000deaf001f` | docs: hand off r9 fix i |
| 13:45:24 | `0c2df19e61fa` | docs: publish r9 theory-engine release gate |
| 13:46:09 | `58d9cfc841b2` | docs: hand off r9 release gate |
| 13:51:24 | `f363a6cfc832` | docs:r9-local-release-accepted |
| 13:54:40 | `8c0c3f044ef9` | Merge legacy PR 7 |
| 13:56:14 | `fc02cd7bb3a3` | docs:r9-record-github-release |
| 13:59:00 | `cbbce681de58` | Merge legacy PR 8 |
| 14:15:59 | `18afa3c1cb86` | feat:local-service-control |
| 14:16:44 | `6503da6355b9` | docs:handoff-local-service-control |
| 14:21:06 | `99857f935310` | docs:record-riverline-collaboration-practices |
| 14:26:00 | `feeff8522d9a` | docs:normalize-collaboration-guide-formatting |
| 14:29:22 | `7a5ef2658310` | feat: add safe one-command local service control (legacy PR 9) |
| 14:32:03 | `2aa07f920354` | docs:prepare-v0.2.0-source-release |
| 14:34:47 | `205ccf3cc663` | docs: prepare Riverline v0.2.0 source release (legacy PR 10) |
| 15:18:52 | `ed9db62b2f07` | feat: introduce v0.3 decision cockpit |
| 15:19:28 | `49d7e75e244f` | docs: add v0.3 cockpit handoff |
| 15:38:07 | `ce57b9c37115` | feat: add v0.3.1 session drawer |
| 15:44:52 | `2724aa0f88d0` | fix: distinguish unavailable table reviews |
| 15:45:34 | `246bc00188c5` | docs: add v0.3.1 session drawer handoff |
| 15:52:45 | `578b88b7abd5` | feat: add v0.4 learning modes and hint ladder |
| 15:57:20 | `3e0422c244c5` | fix: keep test mode feedback post-action only |
| 15:57:51 | `14b2979e209b` | docs: add v0.4 modes handoff |
| 16:00:46 | `c34a7afe5620` | feat: add v0.5 local learning loop |
| 16:02:51 | `d35e2dcd217f` | docs: add v0.5 learning loop handoff |
| 16:48:41 | `1274fbc4cd2e` | feat: repair cockpit range evidence and add GTO cache |
| 16:49:39 | `17e01ed8cb66` | docs: add v0.5 repair handoff |
| 16:52:07 | `18a0fbae6836` | docs: add v0.5 completion report |
| 17:31:46 | `d0cdc447b2af` | feat: rebuild poker-first table workspace |

</details>

## 2026-08-24

<details>
<summary>展开 11 次提交</summary>

| 本地时间 | 原提交 | 主题 |
| --- | --- | --- |
| 16:29:09 | `0e6679b8eacc` | feat: replace table cockpit with balanced layout |
| 16:34:09 | `40caa16cbce9` | fix: retain review and state-flow coverage |
| 16:35:27 | `72856dfd9491` | docs: add frontend rebuild handoff |
| 17:02:26 | `91b6b5609f54` | feat: route terminal hands into review outbox |
| 17:03:42 | `c340c05cbb4a` | docs: add review boundary handoff |
| 17:07:33 | `64a5541916c4` | docs: research GTO solver workflows |
| 17:08:02 | `1f16aba41a16` | docs: hand off GTO workflow research |
| 17:16:00 | `8c5f0416c961` | test: scope recovery outbox dispatch by topic |
| 17:18:21 | `e8536fb17e2b` | docs: record v0.5 main integration status |
| 17:26:41 | `3274341e0705` | test: retain the real golden journey |
| 18:01:52 | `6a6df4b05f41` | docs: define R10 training rebuild plan |

</details>

## 2026-08-25

<details>
<summary>展开 17 次提交</summary>

| 本地时间 | 原提交 | 主题 |
| --- | --- | --- |
| 22:36:12 | `e4a45ac851cd` | feat: add posthand review evidence contracts |
| 22:41:35 | `1ec22f4f7642` | feat: materialize terminal posthand review evidence |
| 22:42:27 | `2ec19776d1b7` | docs: hand off R10-01 review materializer |
| 22:43:10 | `ed0b78108145` | Split live play from solver review |
| 22:43:46 | `5c8bf4bc6504` | Add R10-02 handoff |
| 22:45:01 | `8a41cc68e1e3` | docs: record R10 S1 acceptance |
| 22:50:20 | `6cfa212b4b98` | feat: add idempotent posthand solver jobs |
| 22:51:00 | `d45b097b0a6d` | docs: hand off R10-03 solver jobs |
| 22:55:43 | `c4a0917ed7f6` | Add R10-03 review handoff |
| 22:58:18 | `a4b35fc5be9b` | fix: preserve posthand job terminality |
| 22:58:58 | `c7079c2738e7` | docs: update R10-03 handoff after repair |
| 23:01:22 | `7ef5dd616808` | Add R10-03 P1 fix re-review |
| 23:05:01 | `3409ca25ef3c` | docs: record R10 S2 acceptance |
| 23:13:52 | `1719e11206e1` | feat: produce review-safe L2 river artifacts |
| 23:14:37 | `56e86ebf3107` | Add posthand solver range browser |
| 23:14:42 | `581505484bdf` | docs: hand off R10-04 L2 artifacts |
| 23:15:13 | `73a6f9b6f382` | Add R10-05 handoff |

</details>

## 2026-08-26

<details>
<summary>展开 45 次提交</summary>

| 本地时间 | 原提交 | 主题 |
| --- | --- | --- |
| 10:04:21 | `005304dc6411` | docs: record R10-04 safety review |
| 10:10:29 | `bd6d7c36210a` | fix: bind L2 review artifact evidence |
| 10:11:20 | `6ffc0dcceb9b` | docs: update R10-04 handoff after repair |
| 10:14:46 | `5e875cdbe954` | docs: record R10-04 re-review |
| 10:15:04 | `1ae80998b07e` | docs: correct R10-04 re-review metadata |
| 10:22:29 | `b858ea5cff18` | fix: bind L2 projection contents |
| 10:23:15 | `2476cdb19538` | docs: update R10-04 range binding handoff |
| 10:26:40 | `dc7235f23cd7` | docs: record R10-04 final re-review |
| 10:28:31 | `942a82cbf2a8` | fix: bind L2 actor to review decision |
| 10:29:13 | `dcd95e76ccc7` | docs: update R10-04 actor binding handoff |
| 10:31:26 | `5df3f9e90491` | docs: record R10-04 final safety re-review |
| 10:32:38 | `c7b9c0f8779c` | docs: record R10 S3 acceptance |
| 10:37:30 | `ee7c0b85b145` | feat: add evidence-bound posthand coach gateway |
| 10:38:10 | `55fc3695247b` | docs: hand off R10-06 coach gateway |
| 10:44:15 | `df22486b50f2` | docs: hand off R10-06 P1 review |
| 10:51:01 | `54f046e4ea48` | fix: require trusted evidence for coach solver claims |
| 10:51:59 | `35c1397a4344` | docs: update R10-06 coach gateway handoff |
| 15:28:53 | `710e0638d3b6` | docs: record R10-06 repaired review |
| 15:36:28 | `58d8ac9f6457` | fix: seal coach solver issuance facts |
| 15:37:33 | `d786d3c9bac6` | fix: fail closed on invalid coach issuance |
| 15:38:10 | `c03ba69b4e00` | docs: update sealed R10-06 handoff |
| 15:43:26 | `f79c51c3747b` | fix: require resolver-issued coach facts |
| 15:44:11 | `6a772c0b8e3f` | docs: update resolver-issued R10-06 handoff |
| 15:46:45 | `1d512b33592b` | fix: reject absolute degraded coach directives |
| 15:47:16 | `4823b9ee5818` | docs: update final R10-06 handoff |
| 15:49:20 | `3259ffa58ef8` | fix: forbid degraded coach action directives |
| 15:49:53 | `47d324549e6d` | docs: update fail-closed R10-06 handoff |
| 15:52:33 | `a99f25202b86` | docs: record R10-06 final review |
| 15:53:29 | `80fd28935666` | docs: record R10 S4 acceptance |
| 16:07:30 | `8aa41a59a533` | feat: persist terminal posthand evidence |
| 16:08:12 | `8e25a46fc3a3` | docs: hand off R10-07A evidence pipeline |
| 16:13:45 | `b43ec992e596` | docs: hand off R10-07A P1 review |
| 20:42:07 | `bc86e1838d53` | fix: seal posthand lifecycle input |
| 20:42:33 | `5656aef4d3f0` | docs: update R10-07A safety handoff |
| 20:46:21 | `2d776af243fc` | docs: record R10-07A re-review |
| 20:48:06 | `1d4f11dd548f` | docs: record R10-07A acceptance |
| 20:55:43 | `f3d012dd3e81` | feat: expose evidence-bound coach briefs in reviews |
| 20:56:22 | `ad196eeed1e0` | docs: record R10-07B handoff |
| 21:01:08 | `fe95d0c51e80` | docs: record R10-07B review block |
| 21:02:50 | `7dc172462b34` | fix: redact durable event IDs from reviews |
| 21:03:14 | `64769e07ce04` | docs: update R10-07B handoff for redaction |
| 21:16:49 | `bf6834c9600d` | feat(reviews): render posthand solver evidence |
| 21:17:23 | `25ac016d109f` | docs: add R10-07C handoff |
| 21:25:47 | `f77ed964ad45` | test(e2e): assert posthand review journey |
| 21:28:02 | `2fde8eed0976` | docs: record R10 review integration gate |

</details>

## 2026-08-27

<details>
<summary>展开 26 次提交</summary>

| 本地时间 | 原提交 | 主题 |
| --- | --- | --- |
| 10:48:08 | `211b4eb2831e` | feat: seal posthand hu river l2 evidence |
| 10:52:49 | `4559bfb4b6a2` | fix: persist sealed l2 commitment capability |
| 10:57:13 | `57e2c2446b88` | docs: close r10 sealed solver release |
| 17:13:58 | `96a539e66a7c` | docs: compare gto product interaction patterns |
| 17:25:24 | `71dc64a0fd1a` | feat: add verified preflop strategy matrix |
| 17:25:59 | `5ebefc76f69b` | docs: record r11 strategy workspace handoff |
| 17:40:16 | `503e53d290ef` | fix: make theory fallback actionable |
| 17:40:56 | `5ff9ad208900` | docs: record live fallback experience handoff |
| 17:51:35 | `0d0cbe19f899` | feat: make posthand review usable |
| 17:52:03 | `f8a9613985c8` | docs: record review studio UX handoff |
| 22:08:57 | `1e1d3453e57e` | feat: run posthand solver review jobs |
| 22:09:41 | `d3eb1cc60654` | docs: record solver vertical slice handoff |
| 22:10:01 | `67b7fc2b45a6` | docs: correct solver handoff commit |
| 22:59:58 | `a8b3a1c6dde3` | feat: make training table facts trustworthy |
| 23:00:36 | `f76373572199` | docs: hand off table facts trust slice |
| 23:03:12 | `6103aa3d930b` | feat: expose fixed 100bb trainer entry |
| 23:03:48 | `deba1b12d26c` | docs: update table trust handoff |
| 23:23:33 | `f8d46e94105a` | fix: reserve table space for actions |
| 23:24:01 | `1c0e54317ec4` | docs: record table layout verification |
| 23:29:25 | `7b5c025520c3` | feat: render exact theory bet tree actions |
| 23:30:08 | `bd0bb70e2542` | docs: record theory bet tree delivery |
| 23:34:47 | `919c3f70ab89` | fix: keep matrix out of table workspace |
| 23:35:26 | `08d3d34cef94` | docs: record matrix workspace correction |
| 23:37:27 | `42b40f7720ce` | feat: add experimental sizing controls |
| 23:38:17 | `b366a5d5a044` | docs: record experimental sizing controls |
| 23:43:28 | `d48a3b130e2f` | fix: clarify evidence scope and bot actions |

</details>

## 2026-08-28

<details>
<summary>展开 13 次提交</summary>

| 本地时间 | 原提交 | 主题 |
| --- | --- | --- |
| 11:32:59 | `b49eafc34a8e` | feat: preserve posthand range snapshots |
| 11:51:09 | `7338a5999b95` | feat: clarify solver review evidence states |
| 11:51:42 | `580296763c42` | docs: hand off solver review UI |
| 11:54:41 | `c6f8a626cc11` | feat: gate solver worker on verified Docker runtime |
| 11:55:16 | `693a32eff349` | docs: hand off solver runtime gate |
| 12:07:26 | `78f1ebe18dfd` | feat: add bounded HU solver profiles and sidecar protocol |
| 12:09:19 | `dcda4cab2ed0` | fix: align solver client with verified runtime image |
| 12:11:23 | `fe583334edd1` | docs: hand off usable solver integration |
| 12:22:57 | `a0dbbb66892a` | fix: harden solver preparation and runtime restart |
| 12:24:06 | `27c831615e6e` | docs: hand off solver startup fix |
| 12:24:31 | `25f1d437a5c6` | docs: correct solver startup handoff commit |
| 12:47:08 | `ee127ae6c14d` | fix: keep completed seats and advisor actions aligned |
| 12:47:58 | `e449a35fb0b8` | docs: hand off table trust fixes |

</details>

## 2026-12-11

<details>
<summary>展开 1 次提交</summary>

| 本地时间 | 原提交 | 主题 |
| --- | --- | --- |
| 15:43:50 | `e6c9cae60ff0` | docs: distinguish the teaching prototype from the Windows HU workbench |

</details>

## 2026-12-12

<details>
<summary>展开 1 次提交</summary>

| 本地时间 | 原提交 | 主题 |
| --- | --- | --- |
| 13:01:40 | `812cac9aaa78` | Merge legacy PR 11 |

</details>
