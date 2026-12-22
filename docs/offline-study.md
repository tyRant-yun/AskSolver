# 工作台只读 Study 档

产品在“打开研究”的离线解库中列出已注册档。S1 为有界子树，
S2 为整树分块档。两者均保存固定策略下的读数；存档通过身份检查
不代表达到收敛目标。此入口不创建求解任务，不调用 CPU、GPU 或 Bot，
也不修改已有的本地解。

## CPU 工作台保存

在 CPU 多街固定解上点击「保存研究」，或选择「更多」里的「保存当前街 .rls」。工作台按当前街起点保存所有后续分支。自动记录浏览位置不会触发整街写入。保存后可在离线解库打开，也可以从「更多」直接进入。

本机文件在工作区的 `cpu-studies/<清单摘要>.rls`。这是基线 Study v1 的 S1 档，读取不需要启动 CPU 求解器。复制到其他可信环境时应独立传递清单摘要。大树超过单档预算或求解器未提供完整发牌域时，保留原解，可以在下一街保存。工作区备份另含草稿和计算制品。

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
