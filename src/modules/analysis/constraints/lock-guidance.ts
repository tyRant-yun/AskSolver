// Keep each answer next to the field that asks for it. These labels are also
// the accessible names of the compact buttons in the two editors.
export const guidance = {
  guide: [
    ["操作说明", "Guide"],
    ["河牌练习 · 下注频率降低 10 个百分点", "River practice · Lower bet frequency by 10 points"],
  ],
  paired: [
    ["操作说明", "Guide"],
    ["配对实验 · 对比同一席的两种打法", "Paired study · Compare the same seat in two scenarios"],
  ],
  rules: [
    ["锁定规则", "Lock rules"],
    ["总频率只约束按原档相容到达加权的整体比例，由求解器选哪些手改变。按 EV 分配优先改代价低的手，再固定各手整行。手工组合只固定你填写的动作。",
      "Aggregate sets one rate weighted by compatible reach in the source. The solver chooses which hands change. EV allocation favors lower-cost changes and fixes each full row. Manual locks only the entries you fill."],
  ],
  root: [
    ["观察根", "Observation root"],
    ["锁点是要改打法的决策，观察根是重算起点。选锁点只看此处及后续。要看之前的下注怎样变，选更早的根。根之前始终按原档，总频率还会冻结根到锁点之间锁定席的决策。",
      "Edit play at the lock. Start the solve there for downstream effects, or pick an earlier root to study earlier bets. Play before the root stays fixed. Aggregate also freezes the locked seat’s decisions on the way from the root to the lock."],
  ],
  mode: [
    ["求解方式", "Solve mode"],
    ["受限均衡让双方优化未锁部分。固定对手时，整席按改后的策略行动，另一席分别对锁前和锁后计算最佳回应。此时需选按 EV 分配或手工组合，总频率没有指定每手打法。",
      "Constrained equilibrium lets both seats optimize free choices. Fixed opponent compares the other seat’s best responses before and after the edit. Choose EV allocation or manual for this mode. Aggregate alone leaves individual hands unspecified."],
  ],
  action: [
    ["目标动作", "Target action"],
    ["选择要调整频率的动作。下注至 50 bb 指本街累计下注到 50 bb。金额和可选动作沿用原档，其他动作分配剩余频率。",
      "Choose the action whose frequency should change. Bet to 50 bb means 50 bb committed on this street. The source amounts and menu stay fixed. Other actions share the remainder."],
  ],
  delta: [
    ["调整（百分点）", "Change (pp)"],
    ["直接在原频率上加减。65.25% 填 −10 得 55.25%。若相对减少 10%，才是 65.25% × 0.9 = 58.725%。目标须在 0% 到 100% 之间。",
      "Add points to the original rate. Enter −10 at 65.25% to get 55.25%. A relative 10% reduction would give 65.25% × 0.9 = 58.725%. Keep the target between 0% and 100%."],
  ],
  rounds: [
    ["轮数", "Iterations"],
    ["受限均衡填 1 到 1000 的整数。更多轮会增加计算量，完成轮数后仍要检查受限半 NashConv。固定对手只做一次最佳回应，轮数固定为 1。",
      "Use 1–1000 whole iterations for constrained equilibrium. More iterations cost more work. Check the constrained half NashConv afterwards. Fixed opponent uses one exact best response."],
  ],
  temperature: [
    ["温度", "Temperature"],
    ["填大于 0 且不超过 100 的底池倍数。100 bb 底池填 0.05，按 5 bb 的尺度比较动作 EV。越小越优先动损失小的组合，越大分配越分散。",
      "Enter a pot multiple above 0 and at most 100. At 100 bb, 0.05 compares action EVs on a 5 bb scale. A lower value prioritizes lower-cost hands. A higher value spreads changes across more hands."],
  ],
  manual: [
    ["逐手频率", "Per-hand frequencies"],
    ["按存档顺序选一手可达组合。填写最终百分比，0 禁用动作，留空分配余量。每手至少填一项，合计不能超过 100%，全填时须正好 100%。固定对手按原比例补齐，原余项都为零时均分。",
      "Choose a reachable hand in archive order. Enter final percentages. Zero forbids the action. Leave blanks for the remainder. Fill at least one field per hand, at most 100% in total, exactly 100% for a full row. Fixed opponent uses original proportions, or equal shares if all free entries were zero."],
  ],
  preview: [
    ["预览与预算", "Preview and cost"],
    ["先核对动作、目标和冻结的上游，再看资源。涉及组合按相容到达统计，联合权重占比反映它们在锁点的份额。窗口节点和双方私牌对决定工作规模，预计内存包含读档和求解。横线表示暂时没有估算。",
      "Check the action, target and frozen decisions first. Affected hands count compatible holdings. Their joint weight gives their share at the lock. Work depends on nodes and private hand pairs. Memory includes the reader and solver. A dash means no estimate yet."],
  ],
  result: [
    ["结果解读", "Reading results"],
    ["按原权重核对目标。双方到达变化后，实际频率可偏离目标。比较同一席在观察根的 EV。受限半 NashConv 衡量允许动作下还可改进多少，解除锁定复评同一策略。受限值很小也不能证明无锁均衡。",
      "Check the target under source weights. Changes in reach can shift the actual frequency. Compare the same seat’s EV at the root. Constrained half NashConv measures remaining gains from legal deviations. Unlocked reassesses the same strategy. A small constrained gap cannot certify an open equilibrium."],
  ],
  pairedRoot: [
    ["观察根", "Observation root"],
    ["观察根之前的打法和到达保持原样。选择能同时覆盖所有锁点和观察点的决策。跨分支时往前选共同的根。根越早，通常要展开的行动和发牌越多。",
      "Play before the root fixes the incoming ranges. Pick a decision covering every lock and observation. For different branches, choose a common earlier root. Earlier roots usually include more actions and deals."],
  ],
  hands: [
    ["实体组合", "Physical hands"],
    ["只选相容且可达的手。筛选仅改变列表，用“仅选筛选结果”才能选中匹配项。“全选可达”会包含筛选外的手。每个选中组合都会应用相同的最终百分比。",
      "Choose compatible reached hands only. Filtering changes the list. Select matches chooses filtered hands. All live also includes hands outside the filter. Each selected hand gets the same final percentages."],
  ],
  pairedMode: [
    ["求解方式", "Method"],
    ["固定对手比较同一席锁前与锁后的最佳回应。双方重求会从头分别求无锁与受限策略，未填的部分由求解器优化。两种方式的收益差回答不同问题。",
      "Freeze opponent compares the same seat’s best responses before and after locking. Re-solve both starts separate open and constrained solves from scratch and optimizes free choices. These EV changes answer different questions."],
  ],
  pairedRounds: [
    ["每侧轮数上限", "Rounds per run"],
    ["无锁与受限各自最多运行 1 到 4096 轮，达到目标可提前结束。加轮会增加计算量。若未全部达标，结合价值差界判断方向。",
      "Each open and constrained solve gets its own limit of 1–4096 rounds and can stop early at target. More rounds increase work. Check the value bounds if either run misses its target."],
  ],
  target: [
    ["目标占根池 %", "Target % of pot"],
    ["按各自允许动作检查半 NashConv。收敛目标须大于 0 且不超过 100，越小越严格。填 0.01 表示根底池的 0.01%，根池 100 bb 时为 0.01 bb。动作频率在组合处填写。",
      "Each run checks half NashConv on its allowed actions. The target must be above 0 and at most 100. Smaller is stricter. Enter 0.01 for 0.01% of the root pot, or 0.01 bb at 100 bb. Set action frequencies in the hand editor."],
  ],
  points: [
    ["锁定点", "Locks"],
    ["最多锁同一席的 8 个决策。先应用手牌，再沿行动线添加。若前一锁使后续指定组合必然不可达，需修改前一锁或移除该组合。替换前核对选中手牌，误改可撤销。",
      "Use up to eight decisions for one seat. Apply the hands before following the line. If an earlier lock cuts off a later hand entirely, revise the earlier lock or remove that hand. Check the selection before replacing rows. Undo reverses the last edit."],
  ],
  observe: [
    ["附加观察", "Observations"],
    ["观察根和锁点已纳入比较。还可加入最多 8 个节点，例如跟注后的发牌点和具体河牌。观察只在报告里增加对比，不会锁定动作。零到达时不显示条件 EV。",
      "The root and locks are included. Add up to eight observations, such as a deal after a call and a specific river. Observations add comparisons without fixing actions. Conditional EV is unavailable at zero reach."],
  ],
  cost: [
    ["预检成本", "Check cost"],
    ["核对每手的原频率与固定值，再检查物理节点、节点私牌对及每侧轮数。如有展开工作量，它按完整物理节点和双方范围宽度计算，减轮不会降低这部分。内存估算含读档与工作区，报告大小另计。确认计算后保存配对报告，原档保持只读。",
      "Check each hand’s original and fixed frequencies, then physical nodes, private hand pairs and rounds per run. Traversal work depends on physical nodes and both range widths. Fewer rounds cannot reduce it. Memory includes the reader and workspace. Report size is separate. Run saves a paired report and leaves the source read-only."],
  ],
  pairedResult: [
    ["结果解读", "Reading results"],
    ["比较同一席。仅改锁行显示应对方尚未调整时的变化。固定对手看两次最佳回应之差，双方重求看无锁与受限之差。差界含零时方向不确定。各节点 EV 不能沿路径累加。",
      "Compare the same seat. Edits only shows play before adaptation. For a frozen opponent compare the two best responses. For paired solves compare the open and constrained runs. Bounds spanning zero leave the direction uncertain. Never sum node EVs along a path."],
  ],
  rejected: [
    ["如何处理", "What to do"],
    ["先看拒绝原因，检查频率是否越界、组合是否可达。预检提前停止时，横线表示缺少估算。读档或内存超限时，减少轮数无效。若窗口过大，可改选仍覆盖全部所选点的更晚观察根，重算范围也会改变。只有按轮累计的工作量超限时才考虑减轮。修改后重新预检。",
      "Check the reason, frequencies and hand reach. Dashes mean no estimate yet. Fewer rounds cannot fix reader or memory limits. For a large window, a later root can help if it still covers every selected point. This changes the scope. Reduce rounds only for work that scales with rounds. Check again after editing."],
  ],
  reconnect: [
    ["如何处理", "What to do"],
    ["先核对作业状态。已有作业号时使用重连。提交未确认时用原请求重试，以免重复创建。若要修改计划，请先确认旧任务状态，再返回编辑并重新预览。",
      "Check the job status first. Reconnect with an existing job ID. For an unconfirmed submission, retry the original request to avoid duplicates. Before editing, check the previous job then preview the revised plan."],
  ],
} as const;

export type HelpTopic = keyof typeof guidance;
