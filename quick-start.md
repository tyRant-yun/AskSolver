# 快速上手：第一次 HU 河牌研究

[返回 Riverline 产品主页](../README.md)

这个小例子由 Riverline 手工编写，**不是任何网站的策略表或 GTO 建议**。它只用三手具体组合，方便验证设置和看懂结果。首次打开可以先点「打开入门解库」，不用等待求解。 要亲手试算，可以按下面的河牌设置输入。

如果你使用的版本已包含「入门 · 河牌小范围」，可在「研究模板」中直接选它。旧候选包没有这个入口时，手工输入也能得到同一棵树。

## 1. 填写局面

运行 Riverline 后点「研究」，新建研究。在「局面与双方范围」中输入：

| 设置 | 值 |
| --- | --- |
| 公共牌 | `2c 3d 7h 9s Jc` |
| 根底池 | 2 bb |
| 有效后手 | 10 bb |
| OOP（先行动） | `AcAd:100, QcQd:50` |
| IP（后行动） | `KcKd:100` |

在对应一方的「原始范围文本」里粘贴这一行。也可以打开 [river-ranges.txt](examples/river-ranges.txt) 逐行复制。OOP 的 QQ 合法组合在示例里只用了 Q♣Q♦；50 表示该**具体组合的输入权重**，不是它在河牌的下注频率。

## 2. 只留一档下注

进入「行动树与计算」。在「高级」里选择标准引擎；河牌 OOP 下注填 `50%`，其余下注和加注留空。可先用 预检给出的可用预算。先点「保存输入并预检」，通过后再点「开始分析」。如果本机预算不足，先核对是否误选成全范围或保留了额外下注、加注尺度。

## 3. 看一个够用的结果

在根节点比较 AA 和 QQ 的行动，再沿 50% 底池下注切到 IP 查看 KK 的应对。不要把「范围权重」「行动频率」和「牌力」当成同一个百分比。最后「保存研究」；以后从「打开研究」重开。若尚有一手练习进行中，先结束整手牌，再进入研究。

![入门河牌示例解算后的策略矩阵：AA 与 QQ 的行动频率、OOP 与 IP 的切换](media/river-workbench-preview3.png)

## English quick start

Open **Study** and enter board `2c 3d 7h 9s Jc`, pot **2 bb**, effective stack **10 bb**, OOP `AcAd:100, QcQd:50`, and IP `KcKd:100`. Use the standard engine, a single **50% pot OOP river bet**, no IP lead and no raises. Run preflight first, then solve. Compare the two OOP holdings at the root and open the IP response after the bet. Save the study to reopen it without solving again.
