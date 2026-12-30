// The route is also the shared key for the language switch and related guides.
export function startReading(t) {
  return [
    {
      slug: "choose-a-solver/",
      section: "start",
      title: t(
        "免费开源的德州扑克 GTO 求解器怎么选",
        "Choosing a free, open-source poker solver",
      ),
      heading: t(
        "选求解器，先拿一手牌试试",
        "Before choosing a solver, test one hand",
      ),
      description: t(
        "用一手双人底池检查求解器能否改范围、保留下注尺度、读出行动 EV 并重开研究。区分本地计算、在线查库与 AI 费用。",
        "A practical test for a free GTO solver. Check range editing, exact bet sizes, action EV, local hardware needs and the cost of optional AI.",
      ),
      lead: t(
        "挑一手经常复盘的牌，写下一个想改的条件。如果只是想查常见局面的打法，先试策略库。如果想知道对手范围收紧以后自己的下注频率会怎么变，就需要能重算该局面的工具。",
        "Pick a hand you often review and write down one thing you would change. A library may already answer how a common spot plays. To find out what happens when your opponent arrives with a tighter range, you need a way to solve the revised game.",
      ),
      parts: [
        [
          t("先做一次能复查的对照", "Set up a repeatable test"),
          t(
            "例如双人翻牌 Q♠ 8♥ 4♦，底池 20 bb，有效后手 90 bb。记录位置、双方到达范围和可选尺度。先查 7♠7♥ 的行动 EV，再检查对七的其他花色组合。只报一个起手牌平均值，很难解释阻断牌带来的差异。",
            "Try a heads-up Q♠ 8♥ 4♦ flop with 20 bb in the pot and 90 bb behind. Record positions, both ranges and allowed bet sizes. Inspect action EV for 7♠7♥, then switch suits. An average for all pocket sevens can hide blocker effects.",
          ),
        ],
        [
          t("让软件回答四个具体问题", "Four things to check"),
          t(
            "记录软件实际接受的输入。若它把 33% 自动换成其他尺度，或合并了接近全下的行动，在比较结果前先找出原因。",
            "Write down the inputs the program actually accepts. If a 33% bet changes size or an action merges into an all-in, account for that change before comparing solutions.",
          ),
          "checklist",
        ],
        [
          t("确认免费范围与运行环境", "Check what runs for free"),
          t(
            "AskSolver 的桌面求解在 Windows 11 x64 本机运行。CPU 可以从翻牌、转牌或河牌开始。可选 GPU Beta 对显卡、驱动和局面有要求。计算本身无需模型密钥。接入外部 AI 时，服务费和获授权的上下文传输另算。",
            "AskSolver solves locally on Windows 11 x64. CPU studies can start on the flop, turn or river. GPU Beta has hardware, driver and game restrictions. Solving requires no model key. An external AI provider can charge separately and receive the context you authorize.",
          ),
        ],
        [
          t("保存以后再打开一次", "Close it and reopen it"),
          t(
            "保存研究，退出，再回到同一席位、行动线和组合。确认频率能读出，EV 若仍在计算则等它完成。若你经常复盘，重开后找到第一个答案需要多久，也值得计时。",
            "Save, quit and return to the same seat, line and combo. Confirm you can read the frequencies and wait for any pending EV calculation. If you review frequently, time how long it takes to find that first answer again.",
          ),
        ],
      ],
      next: ["local-vs-library/", "cpu-vs-gpu/", "about/"],
      sources: ["manual", "license"],
    },
    {
      slug: "local-vs-library/",
      section: "start",
      title: t(
        "本地扑克求解器与在线 GTO 策略库怎么选",
        "Local poker solver or online GTO library?",
      ),
      heading: t(
        "什么时候查库，什么时候重算？",
        "When should you look up a spot or solve it again?",
      ),
      description: t(
        "以单挑 3-bet 底池为例，逐项核对范围、底池、下注尺度和计算时间，判断已有解能否回答你的问题。",
        "Compare a saved GTO solution with a custom local solve. Match the ranges, pot, stacks and tree before borrowing a frequency from a library.",
      ),
      lead: t(
        "只要问题和已存局面一致，查库就很快。改变输入以后，旧解仍能当参照。要量出这个变化本身的影响，需要用新输入再求一次解。",
        "A lookup is fast when a saved solution matches your question. After you change an input, the original solution remains a useful reference. Measuring the effect of the change takes another solve.",
      ),
      parts: [
        [
          t(
            "翻牌相同，问题可能不同",
            "The same board can describe different games",
          ),
          t(
            "同样是 Q♠ 8♥ 4♦，跟注进来的 BTN 和加注进来的 BTN 可能带着不同的范围。只按公共牌匹配，会漏掉翻前行动、位置、抽水以及双方还能投入多少筹码。",
            "On Q♠ 8♥ 4♦, a button who called preflop can arrive with a different range from a button who raised. Matching the board alone overlooks positions, preflop action, rake and the remaining stacks.",
          ),
          "workflow",
        ],
        [
          t("一次只改一个输入", "Run a one-variable comparison"),
          t(
            "用入门页的范围建立研究 A，保存行动树和质量目标。复制为 B，只下调 BTN 范围中一组非对子高牌的权重，记下改了哪些组合。两次都取同一翻牌、同一节点的 BB 下注频率，再看 7♠7♥。全范围和单个组合可能朝不同方向变化。",
            "Use the tutorial ranges for study A and save the tree and quality target. For B, lower the weight of one group of unpaired high cards in BTN’s range. Record the exact combos. Read BB’s bet frequency at the same flop node in each study, then inspect 7♠7♥. The range and the combo can move in different directions.",
          ),
        ],
        [
          t(
            "先判断差异能否解释",
            "Decide whether the difference is meaningful",
          ),
          t(
            "两次求解都要达到可比较的质量。记录行动 EV 的差值，留意几乎无差异的混合行动。如果换了尺度或其中一边提前停止，先解决这些差别，再把结果归因于范围调整。",
            "Check that both runs reached comparable quality. Record the gaps between action EVs, especially when several actions are nearly tied. If you changed sizes or one run stopped early, resolve those differences before attributing a shift to the range.",
          ),
        ],
      ],
      next: ["quick-start/", "asksolver-vs-gto-wizard/", "strategy-library/"],
      sources: ["inputs", "manual"],
    },
    {
      slug: "asksolver-vs-gto-wizard/",
      section: "start",
      title: t(
        "AskSolver 与 GTO Wizard 的复盘工作流对比",
        "AskSolver vs GTO Wizard for postflop study",
      ),
      heading: t(
        "同一手牌，在两个工具里怎么研究？",
        "How would you study the same hand in each tool?",
      ),
      description: t(
        "比较 GTO Wizard 的预计算解与自定义求解，以及 AskSolver 的本地求解、只读 MCP 和固定网页示例。附双方文档。",
        "Compare GTO Wizard’s library and custom solver with AskSolver’s local workflow, fixed browser example and optional AI integration. Includes primary sources.",
      ),
      lead: t(
        "GTO Wizard 提供预计算策略库，也支持构建自定义解。AskSolver 在 Windows 本机计算自定义局面，官网开放一手固定牌局。选择时最有用的问题是，手里已有一份可查的解，还是要从自己的范围重新建树？",
        "GTO Wizard offers both a library of presolved spots and a custom solver. AskSolver runs custom solves on a Windows computer and offers one fixed hand on the web. Start by deciding whether you want to find a matching solution or build a tree from your own ranges.",
      ),
      parts: [
        [
          t("先找到一个起点", "Find a starting point"),
          t(
            "在 GTO Wizard 可以从已有解预填底池、后手和范围。AskSolver 的入门页提供一手具体的双人牌局，可复制双方范围到桌面版。两条路径都要核对牌面、筹码单位和范围权重。",
            "GTO Wizard can prefill ranges, pot and stacks from a library solution. AskSolver’s tutorial supplies both ranges for one heads-up spot to copy into the desktop app. Check the board, chip units and range weights in either workflow.",
          ),
          "wizard",
        ],
        [
          t("比较一次锁点实验", "Compare one node lock"),
          t(
            "选到河牌同一决策，让对手把某组牌的一半权重分给过牌。先对齐其余可选行动、约束范围与重新求解的部分，再核对自己跟注和弃牌的 EV。锁一个组合和锁全范围频率会产生不同的问题。",
            "Choose the same river decision and assign half the weight of a hand class to checking. Match the remaining actions, the scope of the constraint and what gets re-solved. Compare your call and fold EVs. Locking one combo and imposing a frequency on an entire range define different experiments.",
          ),
        ],
        [
          t("如何读这份比较", "Scope and access"),
          t(
            "这份对照依据双方公开文档。GTO Wizard 的功能权限和费用以其当前方案为准。AskSolver 的本地求解免费，使用外部模型可能产生费用。这里没有在完全相同的树和精度下测两个工具的速度，也不据此评价谁的策略更强。",
            "This comparison uses public documentation from both projects. Check the current GTO Wizard plan for access and pricing. Local AskSolver solves are free and optional model calls can incur fees. There is no matched-tree timing or strategy-strength comparison here.",
          ),
        ],
      ],
      next: ["node-locking/", "local-vs-library/", "mcp/"],
      sources: ["wizard", "wizLock", "manual", "agent"],
    },
    {
      slug: "strategy-library/",
      section: "practice",
      title: t("在本地建立翻后策略库", "Build a local postflop study library"),
      heading: t(
        "下个月还能找到今天这份解吗？",
        "Could you reproduce this study next month?",
      ),
      description: t(
        "给翻后研究记录范围、行动树、存档模式与质量目标，用重开和抽查验证结果。包含可复制的研究记录模板。",
        "Record ranges, tree, archive mode and quality targets for local poker studies. Use a copyable record and a reopen check before adding a solution to your library.",
      ),
      lead: t(
        "一个好用的策略库，应该能把你送回上次的决策。先存一份基准解，把改变对手范围、下注尺度和锁点假设的实验分别保存。",
        "A useful study library takes you back to the exact decision. Save a baseline first. Give each change in range, bet sizing or node-lock assumption a separate study.",
      ),
      parts: [
        [
          t("用局面和假设命名", "Name the game and the hypothesis"),
          t(
            "文件名可以很短，详细输入另存一份记录。用同一单位写清翻牌前已经投入的底池和翻牌开始时的有效后手。范围里保留具体组合权重，别只写“偏紧”。",
            "Keep the name short and a separate record of the inputs. Express the pot at the flop and the effective stack behind in the same units. Keep the actual combo weights. The label “tight” will not reproduce a range.",
          ),
          "record",
        ],
        [
          t("选择保存模式", "Choose a save mode"),
          t(
            "日常 CPU 翻牌研究可以从精简模式开始。对微小频率很敏感时，比较标准或完整模式。若研究目标依赖存档精度，开始计算前勾选独立复核存档。训练误差与存档误差要分开记录。",
            "Start with Compact for routine CPU flop studies. Try Standard or Full when small frequency differences matter. Enable an independent archive check before solving if your study depends on saved-policy accuracy. Keep the training and archive errors separate.",
          ),
        ],
        [
          t("重开时抽查两个节点", "Spot-check two nodes after reopening"),
          t(
            "先核对根节点策略，再沿原行动线找到一张转牌和一个具体组合。新策略档可以按需读取或计算 EV 和权益。缺值时，先确认研究类型、节点可达性和计算状态。备份以后再移动旧工作区。",
            "Verify the root policy, then replay the same line to a specific turn and combo. Policy archives can read or evaluate EV and equity on demand. For a missing value, check the archive type, reach and evaluation status. Back up older workspaces before moving them.",
          ),
        ],
      ],
      next: ["performance/", "quick-start/", "known-issues/"],
      sources: ["manual", "archive"],
    },
  ];
}
