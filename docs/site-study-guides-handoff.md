# AskSolver 内容入口 · 集成交接

离桌教学，四个独立问题、中英八页。没有访问 Windows、生成解、调用模型服务或发布站点。产品源码固定在 05b2a41641a8cf23d44ea15fe049abd98c8f6d18，Core 为 277d4a1d0a33339a4708668a37a45bee253cea53。适用的授权由各项目 LICENSE 和第三方 notices 分别决定，不因引用链接而改变。本包不重分发第三方图片、视频或范围。

## Windows 接入状态

下文保留研究端最初的交接说明。现已合并官方 v0.3.4 发行元数据与教程；本地真实 Edge 渲染 16 个页面、4 种宽度（1440/820/390/320），检查首屏下载及 Star 入口、页面溢出与中英文切换。上线部署、搜索收录不在本次验收内。

## 与现有站点衔接

新增模块只输出与 `performanceGuide(t,link)` 相同的 heading/title/desc/aside/steps。**不要复制 HTML 模板**。在 `scripts/site/guides.mjs` 导入 `{studySlugs,studyGuide}`，在现有 `slugs` 数组末尾展开 `...studySlugs`。把 guide() 内 `const perf = slug === "performance/" ? performanceGuide(t, link) : null;` 的尾部 `null` 改成 `studyGuide(slug,t,link)`。该 renderer 由同一块处理 canonical、og、面包屑、中英文切换及 zh-Hans/en/x-default，现有 build 自动写入 sitemap。采用单层 slug 保持相对路径可用。运行既有 `node scripts/site/build.mjs` 后用 `--check` 检查生成物。不要误把新的教程页套成河牌 AA 的侧栏；缺少其中一处接线时会发生。

## 路由、首屏标题与入口

中文 canonical 为 `https://tyrant-yun.github.io/AskSolver/{slug}/`，英文为 `https://tyrant-yun.github.io/AskSolver/en/{slug}/`。每一对页面的 x-default 指向中文；安装/主页链接保持现有语言。每页各有 #spot、#compare、#interpret、#verify，分别识别局面、比较、释义、复核，不是预期收录的独立页面。

| slug | 首屏问题 / 英文语义 | 从已有哪里进入 |
|---|---|---|
| study-first-query | 为什么全范围和这手 77 的过牌率不同？ / whose frequency? | quick-start 末段；首页工作台实际回执；README “读懂一份解” |
| study-bb77 | 大注少，是不是很亏？ / frequency versus action EV | 首页策略矩阵；README 案例 77；首查教程组合段 |
| study-river-lock | 锁了 +10 个百分点，为何只增加 8.096 点？ / reach-weighted folds | 产品 Node Lock 卡；README 派生案例，链接至 #interpret |
| study-gpu-benchmark | 内核耗时和可验证首查差在哪里？ / measured endpoint | performance 的 GPU 注释区；README benchmark 段；Core W4 报告可选反链 |

首页每处用与问题对应的自然链接文本即可，不建议挂四次重复下载或 Star 按钮。每页侧栏给出一个主来源和一个相关入门页。首查教程不再重复安装/建树步骤；W4 解释不同研究终点，不取代已有 CPU/S3 performance。官网不承诺搜索排名或 stars。GitHub 发布、官网部署、真实页面回读、移动端首屏截图和搜索收录均待本机集成后核实。

## 数据边界

1. 回执：v0.3.4 源码收录的历史工作台回放，生成构建 cf4683e9438d802b6d577439ce119e728cc279db，河牌 9♣6♠2♦A♣3♥。研究根不含此前行动证据。绝不是实况模型回答。
2. 历史 v0.2.0 CPU 教学：Q♠8♥4♦ 上的 BB 77 与 J♠7♦2♣9♥4♠ 的 river lock 均为人工设定范围，源文档记录 d325c8e1e316a6847c87c3e783169c17bbf29dd0。前者全树指标不代表单手误差界。后者原与新权重下的比例不可互换。
3. W4：两张开发牌合成范围；gamma=2 vs gamma=3 是不同平均策略时间权重，不是 GPU vs CPU 速度，不是新版本桌面端计时。测算终点包括 CPU 复验、归档重开后的首查。站点文件附固定 SHA 可查原表。
4. 仅离桌复盘。Windows 桌面 CPU 离线读取不需要 API Key；连接模型服务须自备相应权限/额度。NVIDIA GPU Beta 需预检，不承诺所有卡、树或存档模式均可用。

## 验收

提交的独立测试指令：`node --test tests/site/study-guides.test.mjs`。集成时检查两种语言各 4 条路由 HTTP 200、每页自指 canonical、hreflang 双向一致、sitemap 全覆盖；点击 #interpret 与相关链接。从英文页面不应跳回中文正文。小屏检查标题、段落、侧栏来源是否在折行后仍可理解。根页面、站点地图、README 不在本补丁内，避免与 CTA 工作冲突。