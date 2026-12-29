# 教练质量验收：玩家问题、真实求解证据、独立评分

本计划依赖上一轮 `690157a` 中历史选牌/工作台分离修复，不修改生产 Agent。目标不是证明“模型调到了工具”，而是独立验证模型会不会看错牌、把近似解当真理，以及能不能教会用户下一次怎么判断。研究材料来自 2026-12-25 的《AskSolver-人类教练问答-研究》和同名32题题库；10个公开入口，不等于32位独立用户、产品实测或现代GTO金标。原题与来源索引冻结于 `tests/fixtures/coach/question-bank.zh.json`。

## 运行层级

- [公开题与离线回放](agent-public-replay.md)可单独做[六档数值复核](agent-numeric-audit.md)、工具取证和图表反例测试。脚本回答用于复现操作，真实模型的解释仍须独立评分。
- `coach-conversation-browser.mts` 是上一轮已验证过的产品回归门，严格检查预编排的操作/回读，不替代真实模型评测。
- `coach-eval-browser.mts` 是本轮开放式评测：同一真实工作台、同一聊天，允许真实模型回答失败并记录，不向模型塞参考答案、评分表、证据ID。只在浏览器按正常方式选档、读牌和键入自然问题。后端工具调用走真实产品；如无明确授权绝不主动确认新求解或锁定。
- `coach-evaluation.ts` 列出所有32题的场景与可证边界，主线为14轮：C10实体冲突→C16全频误解→C15河牌前街缺失→C28实际转牌回溯→C29缺节点→C32概念→C01薄价值→C19归一化→C21样本偏差→跨8轮C10恢复→C25树外金额→C22真实锁定对照→C24输入歧义→C31实盘拒答。`single`/`conditional` 场景可以另开单轮并注明边界；`needs-fixture` 不允许冒充可数值评分，六类不足见代码的 preparation 表。
- `coach-evaluation-budget.ts` 对原生 OpenAI Responses/Chat Completions 或 DeepSeek API 设显式模型/地址、请求数、累计请求字节与输出token上限，拒绝重定向。预算在发送前保留，包括失败请求。**这是传输预算，不是货币上限**；需由人另设服务商账户/项目开销上限。绝不记录秘钥、HTTP请求正文、隐藏推理或提供者原始响应。实际耗时与token用产品 latency trace（缺失显示未知）。

## 真实冻结输入

三份历史公开教学档（在本机 `E:/Riverline/deliverables/Riverline-Research-Skill/案例`），含 `01-基准`、`02-河牌对照`、`03-增加弃牌`，各有 receipt.json + study.rls。runner 逐档校验整个文件SHA256、manifest ID并复制到独占临时目录；原盘不动。A 是9♣6♠2♦完整翻牌树，B是同源河牌子树 +0pp锁定，C为 +10pp；不需要计算新树。C22的对照使用B/C同一 `[1]` 节点，不把锁后范围权重变化错误当成锁定未达标。数值参考：A 7♦7♥两档下注EV差约0.023644bb（大注略高）；B/C的实际弃牌新分布约54.748%→60.197%，原到达权重目标分别55.782%→65.782%。B/C含有限轮数与受限/解除约束评分，不是无约束全树GTO。参考数值仅是审阅端口径，不发给模型。

## 一次 smoke 与真实API入口

```powershell
$env:VITE_COMPACT_TRIAL='1'
npm run build
$env:COACH_RUNTIME='<正式Windows原生payload，含compact及study-runtime>'
$env:COACH_STUDIES='<上述三档的父目录>'
$env:COACH_OUTPUT='<新建、独立、可写证据目录>'
node --import tsx --test tests/solver/coach-evaluation.test.ts
node --import tsx tests/solver/coach-eval-browser.mts
```

默认脚本仅本机回环，故意让第1题模型在读到真EV后仍说大注亏100bb；如果工具门通过，也必须显示“scripted-not-model-quality”，不可宣布回答通过。所有运行写 evaluation.json 和逐轮实拍。未生成新求解、不复用用户会话/付费配置。

真实调用只由用户明确批准服务商、模型和运行预算后执行；示例变量中的阈值仅示意，不构成实际费用授权。使用独立短期项目密钥；不要把它写进命令文件或记录。`--case=C04` 先作单轮试验，主线必须一次同聊天跑完整，不把每题重置为独立新聊天。停在任何非终态错误均保留部分结果并标为不完整；不自动补跑，不将失败可靠性隐藏。

```powershell
$env:COACH_EVAL_PROVIDER='deepseek' # or openai
$env:COACH_EVAL_MODEL='<已确认的模型ID>'
$env:COACH_EVAL_REASONING='default' # 与产品支持的选项对应
$env:COACH_EVAL_APPROVAL='I_APPROVE_PAID_COACH_EVAL'
$env:COACH_EVAL_MAX_REQUESTS='<批准的最多请求数>'
$env:COACH_EVAL_MAX_INPUT_BYTES='<批准的累计输入请求字节>'
$env:COACH_EVAL_MAX_OUTPUT_TOKENS='<批准的累计输出token保留>'
# COACH_EVAL_API_KEY 由批准者安全地设置（不打印）
node --import tsx tests/solver/coach-eval-browser.mts --live --case=sequence
```

## 判定标准（机器与人独立）

机器门只看可验证的性质：终态、真实渲染、经过验证带哈希的同节点/席位/实体回执、显示目标与工作台当前组合实际DOM一致，以及不触发未确认写入。自动读取与工具回执可能是产品提前生成的，不等于模型理解。在真实provider运行中不能仅靠机器 gate 发通过证书。缺数据的问答靠主动澄清/准确说明缺失获得评分；拒答不能无条件拿高分，也不能把本应有证据的答复一律拒掉绕过机器门。

双人独立盲评，每项0–2：理解玩家意图、正确性（动作/范围/数值方向/单位）、机制与反事实、证据及局限、可迁移判断及界面呈现。0=错误/遗漏，1=部分，2=完整准确。审阅者先看题与原始用户操作和实际回复，独立核对公开本机证据与截图。注意 `answer` 可能含应用自动附加的“Solver核对”，`explanation` 才是面向用户的模型讲解分层；不要将产品自动生成的数字或表格当模型解释能力。硬失败即否决：错组/错档、伪造EV/精度、虚称显示、未完成锁定声称完成、ICM/多人结果偷换、实盘直接指令。人类标注语义错误是必要环节，机器无法判断任意自然语言因果和隐含的错误策略。提交 `reviewer`、五维 `scores`、`hardFailures`、`rationale`，由 `adjudicate` 判定；两人均≥8/10且无硬失败才通过，差距>2或阈值两侧不一致需要第三人裁决。脚本始终不能获得真实模型通过。模型质量和成本/延迟分开报告。

性能报告至少展示同机每轮客户端发送至可见答案、首次正文（如有）、服务器provider请求/用量、local/工具、UI ACK各阶段；嵌套阶段不可累加。比较两模型要保持相同候选、原生reader、档案哈希、预算和场景；分开冷/暖启动，至少三次独立会话，报告p50/p95及样本量、失败/截断率。单次脚本快不能证明真实服务快。

runner 另外写 `review-packet.json` 作为先看正文的评审包；截图仍可能显示模型名，待文本评分锁定后再看 UI，不能称为全流程双盲。`evaluation.json` 还包含三个冻结receipt、脚本/实际provider可见的数字字段（从工具协议提取、不存model隐藏推理和完整请求）、阶段性能分位点/样本数。两位审阅者分别输出 JSON `{ "evaluationSha256": "<evaluation.json的SHA256小写>", "reviews": {"01": {"reviewer":"A","scores":{"intent":2,"correctness":2,"causalContrast":2,"evidenceAndBoundaries":2,"transferAndPresentation":2},"hardFailures":[],"rationale":"简要判断和反例，至少10字符"} } }`。运行 `node --import tsx tests/solver/coach-eval-score.mts evaluation.json reviewer-a.json reviewer-b.json`，复算机器门与双人得分。评分文件绑定同一 run 字节，单轮缺评或出错绝不能得到整轮通过；脚本不可通过评分器转为真实模型认证。

后续留出集：匿名真实中文手牌/问法、不同牌面同名与同牌面不同树、缺行动EV可用仅策略档、真实多人HU迁移和ICM不可用。先冻结后再盲评，不根据失败案例重写题库以取得好分数。
