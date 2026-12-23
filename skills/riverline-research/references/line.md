# 从口述到有权重的行动线

先列出各席的起始范围和从该席角度真正经历过的选择，再按翻后行动顺序定 oop、ip。位置可以与谁开池无关。下注线由你核对，标签只解释含义。每个组合各自乘条件概率。引擎只接收公共牌阻断后的两份最终到达范围。已知翻后动作若可以在现有树里走到，直接查该路径，避免把同一动作乘两次。

## 输入示例

下例只展示语法。OOP 开池后用不同跟注与再加注频率，IP 极化 3bet，含实体花色特例。将下面整个对象给 range.preview。正式求解复用原样的 board、hero、ranges，再添加求解参数。

```json
{
 "board":["Qs","8h","3c","Td"],
 "hero":{"seat":1,"combo":"Ah5h"},
 "ranges":{"kind":"line",
  "oop":{"base":"AA KK QQ AKo AQs KQs 88 33",
    "steps":[
      {"target":"open","pct":100,"groups":[{"hands":"33 88","pct":65}]},
      {"target":"call","pct":50,"rival":"4bet","rivalPct":20,
       "groups":[{"hands":"AA KK","pct":15,"rivalPct":85},{"hands":"33 88","pct":40}]}],
    "trace":["AsAd","8c8s","8h8s"]},
  "ip":{"base":"AA KK QQ AKs AKo A5s A4s 76s",
    "overrides":[{"hands":"As5s","pct":0},{"hands":"7h6h","pct":50}],
    "steps":[{"target":"3bet","rival":"call","pct":100,
      "groups":[{"hands":"A5s A4s","pct":35,"rivalPct":10},{"hands":"76s","pct":15,"rivalPct":60}]}],
    "trace":["Ah5h","As5s","7h6h"]}
 }
}
```

## 转换和验收

- base 用明确牌表（类名后可用 :25 表示起始权重 25%），或 {"topPct":25} 取线性启发排序的前 25%。先把区间和加号显式展开。不要用线性前 N% 代替用户给出的极化分组。
- overrides 是起始权重的绝对替换，可补牌、删牌（0）或指定花色。每层同一实体组合只能出现一次。若某类通常 25% 但某个花色 60%，可在 base 用类名:25，再在 overrides 改那个组合。若差异在某个步骤，给该类用步骤默认值、单独覆盖特殊组合，或拆成互斥的实体牌组。
- 每个 steps 项按到达该步的权重同时分配目标 pct、竞争 rivalPct 和余量。两者都是百分数，和不能超过 100。分组替换该步的整套分配，没写 rivalPct 就是 0。hands 是无权重的选择器，groups 只能修改已到达的牌，不会新增原来没有的组合。两条分支共用输入分母，只有目标进入下一步。
- 若“剩下的牌里再跟 40%”且先拿出 25% 去 4bet，跟注是原到达的 30%，竞争行动占 25%。若“开池后 40% 跟注、25% 再加”，直接填 40 和 25。不要把单个组合的条件频率和整段范围的目标总量混为一谈。描述有歧义时先问。不要为凑目标总量擅自补牌。
- 每席至多 8 步，每层 64 组，trace 至多 16 个实体组合，至少选英雄、一个边界混合或被阻断的例子。查 line.oop 与 line.ip 中的 base、start、steps 和 trace，逐步核对 input = taken + competing + remaining。allPct 按 1326，inputPct 按这一步输入。trace 是 0–1，示例中 8c8s 为 0.65 × 0.40 = 0.26，8h8s 在公共牌阻断后归零。最终证据包括双方 effectiveWeightedCombos、代表性单手权重及模型假设。
