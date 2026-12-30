import { example as hand } from "./case-readings.mjs";

export function practiceReading(t) {
  return [
    {
      slug: "equity-vs-ev/",
      section: "practice",
      title: t(
        "权益和 EV 有什么区别？一手转牌复盘",
        "Poker equity vs EV with a pot-sized turn bet",
      ),
      heading: t(
        "四成权益，跟注为什么亏？",
        "Why can a call lose money with 40% equity?",
      ),
      description: t(
        "沿 Q♠ 8♥ 4♦ A♣ 上的实际行动线，比较 7♠7♥ 与 9♠9♦ 面对满池下注的权益和跟注 EV。核对底池赔率与河牌后续策略。",
        "Compare the equity and call EV of two pocket pairs on Q♠ 8♥ 4♦ A♣. See where the familiar one-third pot-odds threshold stops answering the question.",
      ),
      lead: t(
        `7♠7♥ 在这里有 ${hand.sevens.equity} 权益，跟注 EV 却是 ${hand.sevens.call}。权益描述摊牌时能分到的底池份额。跟注 EV 还计入这次付款与之后河牌上的行动。`,
        `Here 7♠7♥ has ${hand.sevens.equity} equity and a call EV of ${hand.sevens.call}. Equity measures the expected share at showdown. Call EV also accounts for the price of calling and what happens on the river.`,
      ),
      parts: [
        [
          t(
            "先算一个能直接摊牌的局面",
            "Start with a call that closes the action",
          ),
          t(
            "如果底池是 33.2 bb，对手下注 33.2 bb，你跟注后底池共 99.6 bb。在没有抽水也不再下注的假设下，跟注保本需要 33.2 ÷ 99.6，也就是 33.33% 权益。这一步只是对照计算。",
            "Suppose the pot is 33.2 bb and your opponent bets 33.2 bb. Calling makes the total pot 99.6 bb. With no rake and no further betting, break-even equity is 33.2 ÷ 99.6, or 33.33%. That is our control case.",
          ),
        ],
        [
          t("把河牌行动放回来", "Put the river back in"),
          t(
            "公开示例从 20 bb 底池、90 bb 后手开始。翻牌 Q♠ 8♥ 4♦，BB 打 33% 底池，BTN 跟注。转牌 A♣，BB 过牌，BTN 打满池。此刻跟注后双方仍有筹码。河牌可能过牌摊牌，也可能继续下注，导致额外支付或弃牌。",
            "The study begins with 20 bb in the pot and 90 bb behind. On Q♠ 8♥ 4♦, BB bets 33% pot and BTN calls. The A♣ turns. BB checks and BTN bets pot. A call leaves chips behind. The river might check through, or a bet could lead to another payment or a fold.",
          ),
          "defense",
        ],
        [
          t("用另一手牌检查解释", "Test the explanation with another hand"),
          t(
            `保持行动线不变，切换到 9♠9♦。跟注 EV 为 ${hand.nines.call}，已经很接近弃牌的 0 bb。这个小差值不足以支持“跟注是明显失误”的结论。单凭这两行也无法确认损失来自哪张河牌，网页示例只开放到转牌。`,
            `Keep the line fixed and switch to 9♠9♦. At ${hand.nines.call}, calling comes very close to folding for 0 bb. That gap alone is too small to label a call a clear mistake. These rows cannot identify which river cards account for the loss. The public study ends on the turn.`,
          ),
        ],
      ],
      next: ["quick-start/", "mixed-strategies/", "ai-poker-analysis/"],
      sources: ["sample", "inputs"],
    },
    {
      slug: "mixed-strategies/",
      section: "practice",
      title: t(
        "混合策略中的频率与行动 EV",
        "How to read a mixed poker strategy",
      ),
      heading: t(
        "很少下注，意味着下注代价很大吗？",
        "How much does a low-frequency bet cost?",
      ),
      description: t(
        "区分单个组合的过牌频率、全范围下注比例与行动 EV，用同一张 A♣ 转牌复查三个读数。",
        "Read a combo’s check frequency, a range’s overall bet frequency and the difference in action EV at the same turn node.",
      ),
      lead: t(
        `7♠7♥ 在 A♣ 转牌上的过牌频率为 ${hand.check}。选择 40% 底池下注，与过牌的 EV 相差 ${hand.difference}。频率回答策略怎样分配行动，EV 差值才衡量这两个选择相隔多远。`,
        `On the A♣ turn, 7♠7♥ checks ${hand.check} of the time. Betting 40% pot is ${hand.difference} behind checking. Frequency tells you how the strategy allocates actions. The EV gap measures what separates those actions.`,
      ),
      parts: [
        [
          t("先定住决策点", "Fix the decision"),
          t(
            "双人 3-bet 底池，翻牌 Q♠ 8♥ 4♦，底池 20 bb，后手 90 bb。BB 下注 33% 底池，BTN 跟注。发出 A♣ 后，停在 BB 第一次行动之前。再点过牌，就已经到了另一个节点。",
            "Start from Q♠ 8♥ 4♦ in a heads-up 3-bet pot, 20 bb in the pot and 90 bb behind. BB bets 33% pot and BTN calls. Deal A♣ and stop before BB acts. Checking would take you to a different decision.",
          ),
          "mix",
        ],
        [
          t("确认分母", "Check the denominator"),
          t(
            `这里 BB 全范围下注频率是 ${hand.range}。它汇总到达这里的相容组合，计入各自权重与阻断。7♠7♥ 的过牌频率只看这一组牌的行动。两个数字的分母不同，不能加起来。`,
            `BB bets ${hand.range} across the range here. That figure weights compatible combos reaching this decision, accounting for card removal. The check frequency for 7♠7♥ conditions on those exact cards. The two percentages have different denominators.`,
          ),
        ],
        [
          t("再换一张转牌", "Change one public card"),
          t(
            "回到发转牌前，分别选 2♣ 和 K♣。每次先记全范围下注比例，再比较同一组合的行动 EV。只要某个组合被公共牌阻断，就将它记为不可用。频率接近零与没有合法组合是两种情况。",
            "Go back to the deal and choose 2♣, then K♣. For each card record the range bet frequency before comparing the same combo’s action EVs. Mark a blocked combo as unavailable. A legal combo with near-zero frequency is a different observation.",
          ),
        ],
      ],
      next: ["equity-vs-ev/", "quick-start/", "node-locking/"],
      sources: ["sample", "inputs"],
    },
    {
      slug: "node-locking/",
      section: "practice",
      title: t(
        "扑克 Node Lock 教程与锁点实验",
        "Poker node locking with a river control study",
      ),
      heading: t(
        "如果对手少诈唬，对九还该跟吗？",
        "Would pocket nines still call against fewer bluffs?",
      ),
      description: t(
        "设计一次河牌 Node Lock 对照，区分组合约束、范围频率和固定策略响应。保留基准解并检查派生结果。",
        "Design a controlled river node lock. Separate combo constraints, aggregate frequencies and fixed-policy responses, then inspect the derived study.",
      ),
      lead: t(
        "把“对手诈唬太少”写成可以复查的行为假设。选一份能重建河牌的桌面研究，保留原解，再比较同一个决策点的跟注与弃牌 EV。",
        "Turn “this opponent bluffs too little” into a testable assumption. Start from a desktop study with a reconstructable river, keep the baseline intact and compare calling with folding at the same decision.",
      ),
      parts: [
        [
          t("先让假设具体到组合", "Specify the affected combos"),
          t(
            "假设某条河牌行动线上，KJ 错过听牌并且对手可以过牌或全下。先核实具体花色、到达权重和原本的下注比例。只有当某个组合原本的全下频率超过 50%，把它改成一半过牌、一半全下才是降低全下频率。",
            "Suppose KJ misses a draw on a river where the opponent can check or jam. Verify the suits, reach weights and original bet mix. A 50% check, 50% jam lock reduces the jam frequency of a combo only if it originally jammed more than half the time.",
          ),
        ],
        [
          t("分开记录两种实验", "Distinguish two experiments"),
          t(
            "约束部分组合后，其他合法行动可能重新分配。若要研究面对完全固定对手的最佳回应，需要固定对手的其余策略。记录实验选择、约束权重和可调整的范围，避免把两种结果混在一起。",
            "With a partial lock, the remaining legal actions can redistribute. A best response to a fixed opponent requires the rest of their policy to be fixed too. Record the experiment type, weights and scope of adaptation.",
          ),
          "lock",
        ],
        [
          t("核对结果类型", "Check which result you received"),
          t(
            "先预览约束。普通河牌锁点可生成派生研究。受预算限制的 CPU 窗口或配对实验有各自的准入条件与输出，配对报告不能当作新的完整解。遇到零到达、强制行动或预检拒绝时，保留原因，换一个有证据的实验。",
            "Preview the constraint first. A regular river lock can create a derived study. Bounded CPU windows and paired experiments have their own admission rules and outputs. A paired report cannot stand in for a full saved solution. If reach is zero, an action is forced or preflight fails, keep the reason and revise the experiment.",
          ),
        ],
        [
          t("回答最初的问题", "Return to the call"),
          t(
            "并排记录两份研究里对九的跟注 EV、弃牌 EV 和原始到达权重。若差值跨过零点，说明在这组假设下偏好可能改变。要判断真实对手是否符合假设，还需要独立观察。",
            "Compare call EV, fold EV and original reach for the exact pair of nines. A sign change in the gap suggests the preferred action may change under this assumption. Establishing that a real opponent behaves this way takes separate observations.",
          ),
        ],
      ],
      next: ["ai-poker-analysis/", "equity-vs-ev/", "strategy-library/"],
      sources: ["window", "pair", "agent"],
    },
  ];
}
