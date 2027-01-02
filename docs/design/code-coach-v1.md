# 离线教练实验 v1

用于复盘已授权的双人研究，禁用于实时对局。实验只存在于隔离的本机测试实例。默认模型、界面、共享权限、存档格式和三种对照模式均不变。

## 开关与问题

在同一进程设置以下变量，另在教练设置中选择 compatible、完全相同的 URL、空密钥和本机模型名。仅使用公开合成研究。不要设置代理、凭据或保存的模型档案。

```sh
export ASKSOLVER_LOCAL_HARNESS=grounded
export ASKSOLVER_LOCAL_HARNESS_ENDPOINT=http://127.0.0.1:18763/v1/chat/completions
export ASKSOLVER_CODE_COACH=1
npm start
```

更简单的复现入口是下方自动测试。它们使用临时目录和合成读者，不需要个人资料或本机存档。实验开关只从进程读取，不能通过问题、URL、MCP 或模型参数打开。停用实验时取消 ASKSOLVER_CODE_COACH 并重启。回到普通实例时同时取消两个 LOCAL_HARNESS 变量，关闭测试模型，重新启动原实例。

选中有正到达权重的行动席组合，使用中文、自动预算或未指定预算。以下问题各自独立。

| 问法 | 核验目标 |
| --- | --- |
| 这手跟全范围的下注频率是多少？ | 当前组合、全范围和底池比例 |
| 为什么这手牌下注这么少？ | 先对比实际权重，再讨论两种分支的可能代价 |
| 这手和同牌类的区别？ | 只补读当前牌类汇总 |
| 比较 QdQh 和 QcQh 的下注频率 | 需选中其一，另一个必须在同一存档中可查 |
| 这手动作 EV 和权益有什么区别？ | 只补读已存的组合价值，缺失时保留策略 |
| 如果转牌是 As 呢？ | 校验街次与可见牌，要求确认完整行动线 |
| 如果对手范围变宽呢？ | 只给研究设计，不生成作业或确认卡 |
| 这个解算是 GTO 吗？ | 说明范围、行动树、约束和整体精度的边界 |

专用路径不接收模型解释文本。开放题、展示、显式另选牌、继续中断回合和手动指定推理等沿用原有流程。开放题新增的中文断言过滤只能拦截部分模式。不要把模型文字当成已认证读数。显示操作仍以渲染证明和复读校验为准。

## 复现

Node 24+。在项目根目录运行。脚本对照使用真实 HTTP 会话和脚本响应，不访问模型。

```sh
npm ci
npm run typecheck
node --import tsx --test tests/solver/local-harness.test.ts
node --import tsx --test tests/solver/code-coach.test.ts
CHROMIUM=/usr/bin/chromium node --import tsx tests/solver/code-coach-browser.mts
node --import tsx tests/solver/code-coach-bench.mts > adversarial.jsonl
node --import tsx tests/solver/code-coach-bench.mts --cooperative > cooperative.jsonl
node --import tsx tests/solver/code-coach-score.mts adversarial.jsonl cooperative.jsonl
```

浏览器检查可省略 CHROMIUM 以使用 Playwright 安装的 Chromium。检查将两个合成回合的真实 HTTP 结果传给客户端 AgentResult，切换 focus，并断言先前文本及新节点金额。完整桌面程序、原生读档与屏幕证明需要另外验证。

真实推理可选。独立启动已校验的本地 Qwen2.5-0.5B-Instruct GGUF Q4_K_M 和 llama.cpp。在没有其他进程占用该端口时执行下列命令。后两条在另一个云端终端运行。

```sh
llama-server -m qwen.gguf --host 127.0.0.1 --port 18763 --offline --no-webui -t 4 -c 32768 -np 1 --temp 0 --seed 42 --no-cache-prompt --cache-ram 0 --jinja
node --import tsx tests/solver/code-coach-bench.mts --live > live.jsonl
node --import tsx tests/solver/code-coach-score.mts live.jsonl
```

测试器只观测固定回环端点请求的字节和工具目录，不转发请求。每题最多两次模型请求、一轮模型工具调用。每轮记录终态、实际调用、工具目录字节、本地预算读取、合成研究读取、操作序列和最终回答。没有提供 usage 的调用记为 null。脚本模式轮换顺序跑三遍，真实模式跑一遍。评分使用与产品代码隔离的固定断言，重复不增加题目种类。leak 仅统计题组中的指定错误语句，useful 仅统计关键字段的覆盖，均需配合原文复核。
