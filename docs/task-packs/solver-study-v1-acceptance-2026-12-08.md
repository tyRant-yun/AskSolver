# 独立 Solver 首版验收（执行中）

唯一验收记录；未执行不代表通过。基线 `a3fee2939984c1baa118f10dd3e9780e80df4e94`，分支 `codex/solver-study-v1`，Windows / Node24.15.0，开工干净。

## S00

源码能力/缺口、旅程、目录与向后兼容合同见[任务包](solver-study-v1-2026-12-08.md#s00-源码核对2026-12-08-执行聊天)。首份真实来源通过固定原生 `query-cfr` 校验哈希并查询；证据 `.artifacts/solver-study-v1/cfr-query.json`，SHA `2ee5511cefb6fd95023a569aaec25b8abc54095c3ecbf96238665dd6619f1e57`，78893454 bytes。原始缓存未用于EV。

## S01

已实现独立目录和草稿/固定引用保存、同源CFR只读节点导航。新增可选 `real.studies`，旧 `research.origin` 不变，继续使用 DiskStore journal/备份、现有权限与MCP注册。真实来源仅允许服务端固定清单，打开才校验哈希；不扫描默认用户库。

`node --import tsx --test --test-concurrency=1 tests/solver/study-library.test.ts tests/solver/research-context.test.ts`：2通过、0跳过；覆盖独立记录无手牌身份、重启、版本冲突、缺失/损坏引用拒绝，以及旧原点/新真实河牌解分离和恢复。临时数据使用系统临时目录并关闭后清理。日志 `.artifacts/solver-study-v1/s01-tests.log`。类型检查通过，business schema已生成。

浏览器旅程、真实来源业务工具门、备份恢复和最终集成待执行；此阶段尚不标为全部完成。

## S02–S05

待实施与验收。未修改固定数值核、Bot、PokerKit、旧profile预算；未运行全量求解/强度实验，未安装、推送、部署或操作日常5174。
