# Riverline 第一次研究

[图文指南](https://tyrant-yun.github.io/riverline/quick-start/) · [返回官网](https://tyrant-yun.github.io/riverline/) · [安装与排错](windows-installation.md) · [English quick start](#english-quick-start)

先从「打开入门解库」开始，浏览已经算好的翻牌例子。选中一个有颜色的格子，看组合的行动频率，再沿行动线点选一个动作。要自己求解，建议先试下面的小范围河牌。两种案例均是原创教学输入，不能当作通用打法。

## 小例 · 河牌拿到 AA

新建一个两人研究，选择「入门 · 河牌小范围」模板，或按下表填写。也可[复制范围文本](examples/river-ranges.txt)。

| 设置 | 输入 |
| --- | --- |
| 公共牌 | `2c 3d 7h 9s Jc` |
| 根底池 / 有效后手 | 2 bb / 10 bb |
| OOP 先行动范围 | `AcAd:100,QcQd:50` |
| IP 后行动范围 | `KcKd:100` |

1. 在「行动树」将河牌 OOP 下注填为 `50%`，其余下注和加注留空。进入「计算」，选择 CPU，运行「预检资源」，通过后选择「开始分析并保存」。
2. 在根节点比较 AA 和 QQ 的打法。QQ 后的 50 是 Q♣Q♦ 的输入权重，不代表下注频率。
3. 点选半池下注，再看 IP 的 KK 会如何应对。以后从「打开研究」重开。

## 官网案例 · 红桃听牌落空

[工作台演示](https://tyrant-yun.github.io/riverline/#case)使用 7007e10 的本地 CPU 引擎。正式版菜单与演示画面可能不同。请先验证小例，再尝试这组较宽的输入。

1. 牌面 `Qh 8h 5c 2s Jd`，根底池 10 bb，有效后手 30 bb，无抽水。在双方的原始范围文本中分别粘贴 [OOP 的 377 个组合](media/OOP.txt) 与 [IP 的 264 个组合](media/IP.txt)。[先行动方设置](media/input.webp) · [后行动方设置](media/ip.webp)
2. 标准 CPU 引擎。OOP 河牌下注 `33%,75%,125%`，IP 河牌下注 `75%`，双方加注为空。时间上限 120 秒、迭代上限 200、目标质量 0.3%。[完整输入与解标识](media/case.json) 用于核对参数，不是可直接打开的研究存档。
3. 预检并启动分析。选 AQs 查看 A♣Q♣ 的频率与行动 EV。切换 3.3 / 7.5 / 12.5 bb 的分支，比较 IP 整体范围的跟注频率。这一栏统计整个范围，并非某一个花色组合。
4. 保存结果并从[研究库](media/lib.webp)重开。输入变化后请重新求解。

## English quick start

Open the starter library (打开入门解库) to explore a solved flop. For a small CPU solve, create a new study with board `2c 3d 7h 9s Jc`, pot 2 bb and 10 bb effective. Set OOP to `AcAd:100,QcQd:50` and IP to `KcKd:100`. Choose the standard engine with one 50% pot OOP bet, no IP bet and no raises. Run preflight (预检资源), then solve and save (开始分析并保存). Compare AA and QQ, then follow the bet to see how KK responds. Reopen it from 打开研究.

To reproduce the [website example](https://tyrant-yun.github.io/riverline/en/#case), set `Qh 8h 5c 2s Jd`, 10 bb pot, 30 bb effective, no rake. Paste the [OOP](media/OOP.txt) and [IP](media/IP.txt) ranges separately. OOP can bet 33%, 75% or 125% pot. After a check IP can bet 75%. No raises. Set the standard CPU solver to 120 seconds, up to 200 iterations and a 0.3% target. Compare how often the entire IP range calls at each size. The [input record](media/case.json) documents the example, not a loadable study. The walkthrough shows an earlier build.
