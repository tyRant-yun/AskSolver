# 工作台只读 Study 档

产品在“打开研究”的离线解库中列出已注册档。S1 为有界子树，
S2 为整树分块档。两者均保存固定策略下的读数；存档通过身份检查
不代表达到收敛目标。此入口不创建求解任务，不调用 CPU、GPU 或 Bot，
也不修改已有的本地解。

## CPU 工作台保存

在 CPU 多街固定解上点击「保存研究」，或选择「更多」里的「保存当前街 .rls」。工作台按当前街起点保存所有后续分支。自动记录浏览位置不会触发整街写入。保存后可在离线解库打开，也可以从「更多」直接进入。

本机文件在工作区的 `cpu-studies/<清单摘要>.rls`。安装基线读写器后，从翻牌起点保存通用 HU 解（输入版本 8、9）时优先生成 Study v1 S2。写入时按行动与发牌路径核对公开树，按组合重新排列双方的 EV、权益、策略和行动 EV，按转牌分块。该过程读取原解，不重新求解。单块组原始预算 1 GiB，写入时限 30 分钟。空间不足或用户取消时保留原解，清理临时文件。

当前街是转牌或河牌、树结构与基线模板不一致、或没有安装 S2 运行环境时，使用基线 S1 保存完整子树。读 S1 无需 Python。重复保存同一解的同一起点会打开已登记档。超过单档预算或原解未提供完整发牌域时，可在下一街保存。工作区备份另含草稿和计算制品。跨环境复制时应独立传递清单摘要。

## GPU 研究与统一解库

GPU 固定策略评估完成后，解库直接登记 `resident-flop-v1/<id>/values.rls`。打开研究后可从「更多」进入「打开整树研究档 · S2」。启动时会核对评估回执、策略来源、局面与节点数。解库复用原文件，按需读取并校验分块。只有策略文件 `policy.rlp` 的任务需先完成评估。原生计算制品、研究笔记、浏览位置仍留在各自工作区。

## 本机 S2 运行环境

使用已配置的 GPU 评估环境，或在浏览器服务启动前将 `RIVERLINE_STUDY_RUNTIME` 设为受信 JSON 文件的绝对路径。文件仅包含 `python` 和 `evaluationRoot` 两个绝对路径。前者指向 Python 3.11+，后者指向从锁定的 Solver 32e5b21 导出的原始源码目录，包含 `study` 与 `cuda/worker`。读写前核对源码摘要。桌面构建的 `-ResidentSolverSource` 自动附带读写器，仅 CPU 构建可传 `-StudySolverSource`。读 S2 和导出 CPU S2 均不需要 CUDA 驱动。

回归检查可设置 `RIVERLINE_TEST_EVALUATION_ROOT` 指向同一导出目录，按需设置 `RIVERLINE_TEST_PYTHON`，执行 `node --import tsx --test tests/solver/cpu-stream.test.ts`。

## 配置

从受信的求解器交接获得兼容两种存档的 viewer.pyz 及其 SHA-256、
每档的独立清单摘要。使用本机 Python 3.11+，把下列 JSON 存在受信
配置目录，文件名和所有路径都使用绝对路径，摘要用 64 个小写十六进制字符。
不要把配置、档案、读取器或私有范围提交到仓库。

```json
{
  "python": "C:/Python313/python.exe",
  "viewer": "D:/tools/viewer.pyz",
  "viewerSha256": "<读取器文件 SHA-256>",
  "archives": [
    {"label":"河牌子树","archive":"D:/studies/river.study","manifestSha256":"<子树清单摘要>"},
    {"label":"完整三街","archive":"D:/studies/full.rls","manifestSha256":"<整树清单摘要>"}
  ]
}
```

```powershell
$env:RIVERLINE_STUDY_CONFIG = "D:/config/studies.json"
npm start
```

宿主仅从启动配置读解释器和程序。每档一个隔离子进程，使用
`python -I -S -B viewer.pyz ARCHIVE DIGEST serve`。登记时校验清单和根，
查询时校验访问的数据块。未访问块的完整性需在交接时另行执行
`python -I -S -B viewer.pyz ARCHIVE DIGEST verify`。
配置只在启动时读取。运行中保持存档只读。摘要错误、进程中止或档案
移动时检查服务日志与交接回执，恢复原件后重启。不会切换到其他解。

## 查询

- `GET /api/analysis/offline-turn?profile=solutions` 返回目录。使用返回的
  `board=study-<清单摘要>`、`player=0`（OOP）或 `1`（IP），在同一接口
  追加 `path`。根路径为空，后续路径是点分隔的菜单下标。发牌时按
  `menu[].card` 选择实体牌，响应的 `study.path` 保留原档的行动编号和牌名。
- `rows` 是合法实体组合，`blockedRows` 保留阻断审计。可传 `combo=AsKh`
  精确查询任意牌序，组合筛选不改变全范围分母。两方的 `classes` 按各自请求
  返回。联合质量为本方到达权重乘相容对手质量，条件概率按同席总联合质量归一。
- 行动金额以 cbb 表示。逐手 EV 和动作 EV 为当前节点 bb，权益是摊牌概率，
  频率和权益使用 0 到 1 的比例。零质量组合保留原始策略供审计，条件指标缺失
  使用 null。S1 未提供后手时 `stacksBb` 为 null。牌局质量、锁定来源和
  原始策略的可信度以生产回执为准。

## 本地验收

验收配置中的前三档依次为同一 W4 策略的过牌至 2d、3c 河牌子树、整树及对应双锁实验整树。
目录用 `hasNodeLock` 标记锁定。查询中的 `study.nodeLock` 区分参考频率、目标和实际达到频率，
并分别给出受限、解除锁定的半 NashConv（占底池百分比）。`fixed-policy` 只表示按存档策略评估。
运行 `node --import tsx --test tests/local/offline-study.test.ts`。
该测试需要真实档案，缺少配置会失败。它打开普通产品服务，检查坏摘要、
行动与发牌、五张牌双席范围、逐手动作收益、真实零值与空值、关闭和重开。

### 发牌导航与跨牌面报告（chance-menu/1）

普通工作台发牌选择及路径索引仅需要父节点的物理候选牌/条件发牌概率，
不应为选择一张河牌重放全部 48 个子节点。Core JSONL `meta` 响应的
`readerProtocol: "chance-menu/1"` 表示支持独立 `chance-menu` 请求；
旧 reader 不宣告时继续走原有 `chance` 路径。此声明来自受信 reader，
不是写入存档的格式升级，已保存的 Full / Standard / Compact / policy 档无需转换。
返回值校验父局面、实体牌顺序、概率守恒以及不可达状态，仅适用于导航，不含 EV/EQ。
显式 `report=chance` 保留原有完整跨牌面分析合同。

A known conditional deal distribution is preserved even when a subnormal positive parent mass makes the absolute root reach round to zero. This is not an unreachable node: only unavailable conditional probability uses null. Do not infer probabilityStatus from absoluteReach for negotiated chance-menu/1.

### 策略与已保存价值的独立读取（stored-values/1）

有价值的 S2/S3 reader 仅在 meta 宣告 `valueReaderProtocol: "stored-values/1"`
且已认证根返回 `stored-deferred` 时启用。普通定位、行动/发牌导航、矩阵及范围
查询使用 `strategy-node` / `strategy-range`。这些读数不重放 EV/EQ bank，
数值缺失表示尚未读取而非零；旧 reader 没有此能力时仍完整读取原 `node` / `range`。

工作台先显示策略。可见节点摘要或 EV/EQ 视图按需发起 `values=1`，并使用独立、
可取消的 reader 队列，避免阻塞下一个策略节点。已读指标的缓存绑定档案身份、
物理路径、玩家和指标协议；切换节点会中止旧请求，响应身份必须匹配当前策略节点。
显式研究调用、贡献/跨牌面报告仍读取真实存档数值。此路径不会重算或产生新解。
只有策略的 policy 档仍使用独立 fixed-policy evaluation 合同，不可混同已保存价值读取。

公开冻结 Full、Standard、Compact 的路由回归：
`VALUED_QA_PROFILES`、`VALUED_QA_CORE`、`VALUED_QA_OLD_CORE` 和
`VALUED_QA_PYTHON` 分别指向公开档案目录、新旧真实 reader 及 Python，
执行 `node --import tsx --test tests/solver/stored-value-route.test.ts`。
真实浏览器脚本另用 `node --import tsx tests/solver/stored-value-browser.mts /tmp/stored-value-ui`；
须已构建前端并配备可启动的 Chromium，浏览器环境不可用时不算通过。
