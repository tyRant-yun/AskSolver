# 让玩家看见证据

只在玩家希望你演示、定位或已进入演示模式并要求结合画面讲解时使用。向 capabilities.get 传入目标 studyId，检查 reportCapabilities 和 presentation.panels。确认产品版本包含 view.show，且 presentation.active 为真。若没有窗口，请玩家在桌面「打开研究 → 外部 AI 接入（MCP）」选权限再点击「进入 AI 演示」，保持可见。可以先用 node.locate 核对桌面内的 route 并提供文字路径，继续分析。不要擅自打开新浏览器、修改授权或模拟点击。读权限足够展示现有档案。

## 调用

每次用 node.inspect 核实当前 actor、动作顺序与路径。需要具体手牌时，先 combo.inspect 确认 jointMass 正值。view.show 与 node.inspect 一样以真实档案摘要和物理路径定位，另加 panel。MCP 名为 view_show。

策略和行动线矩阵中，玩家要看整格或全部花色时传 `hand:"77"` 或 `hand:"AKo"`，省略 `combo`，核对 `evidence.hand`。具体花色才传 `combo` 并省略 `hand`。未指定花色时不能替玩家选一个组合来代表整格，其他面板不传 `hand`。

- strategy 展示决策节点的范围矩阵。指定 combo 时还可选行动席 seat。对手在行动要先展示对手视角，不能把未行动的英雄当成它。举例 {"studyId":"完整摘要","path":[],"panel":"strategy","seat":0,"combo":"KdKh"}。
- ev 展示转牌或河牌可用的 EV 构成，针对行动席。要解读单手来源，还要用 combo.contributions，别把范围表首行当成玩家的牌。
- ranges 展示双方权益曲线。需要比较两席时，在同一节点按席读取 range.equity，传 includeDistribution=true。十档从低到高，按相容联合到达权重加权。target 用 hand 时，一次拿到该牌类有权重的各花色和高于、等于它的范围份额。分布缺失时不要用均值猜排名。
- composition 打开策略分组。用 range.analyze 或 range.contrast 核对分组数字。打开分组页不表示已经套用了自定义筛选。
- lineage 打开行动线到达率矩阵。用 range.lineage 的 includeActionReach=true 查询 actionLine。其分母按已知公牌重新排除不相容的根对手组合，不含发出该公牌的概率。节点整体含发牌的到达率看对应步骤的 absoluteReach。不可用时说明原因。
- 这三个面板都在决策节点指定行动席。先核对数据再切屏。旧版没有对应面板时，保留当前位置，直接解释可用证据。
- report 仅在 reportCapabilities.chance 可用时展示发牌节点的公共牌报告。只有 physical-deals 时仅解释真实发牌概率，不推断策略或 EV。展示时省略手牌与座位。看指定转牌时，先按实际动作走到发牌节点，然后追加实体牌并改用 strategy。
- 配对实验 `node-lock/2` 只返回作业报告，不能通过 view.show 展示为新研究。仅当河牌实验生成派生档时才对照原档和派生档。要展示受限后的首注，传派生 studyId 并用 path:[]、panel:"strategy"。只有当 referenceComparison 为真时才能说产品附上了原档对照。该对照以原档为基准；独立的零偏差重算与干预之间的差仍需另外算。

只把 view.show 返回 status 为 shown 的页面说成已经展示，并核对返回的 evidence。无回执、失败或断开时提供路径，说明未确认画面。一次只定位一个结论所需的节点，不要连续翻屏淹没玩家。多个问题可按讲解分步展示，最后停在最能回答主问题的视图。用玩家语言说明看哪个面板、哪个组合、哪两列数字、能推断什么及局限。此工具不能输入任意网址、提交求解、接受授权或修改策略。
