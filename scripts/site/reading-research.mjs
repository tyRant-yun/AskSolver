import { example } from "./case-readings.mjs";

export function researchReading(t) {
  return [
    {
      slug: "ai-poker-analysis/",
      section: "ai",
      title: t(
        "如何用 AI 复盘一手德州扑克",
        "Review a poker hand with AI and solver evidence",
      ),
      heading: t(
        "怎样核对 AI 给出的扑克解释？",
        "How can you check an AI hand review?",
      ),
      description: t(
        "用同一份翻后解核对 AI 给出的席位、组合、行动频率和 EV。附可直接使用的复盘问题，以及视图共享与数据边界。",
        "Ask an AI coach to identify a spot, cite combo-level frequencies and compare action EV. Includes a prompt, a worked example and privacy checks.",
      ),
      lead: t(
        "先让助手说出它看到的牌面和行动线。确认双方看的确实是同一个决策点，再追问它如何解释某个数字。复盘可以从下面这道题开始。",
        "Ask the coach to identify the board and replay the action first. Once you agree on the decision, ask it to account for one number. Try the question below with a study you can inspect.",
      ),
      parts: [
        [
          t("把问题限定在一个节点", "Ask about a single decision"),
          t(
            "在桌面研究里选中一个具体组合。使用内置助手，或通过只读接口接入外部工具。网页可以核查示例读数，网页本身不会调用模型。",
            "Select a physical combo in a desktop study. Use the built-in coach or a read-only connection to another tool. The website lets you inspect a worked example without running an AI model.",
          ),
          "prompt",
        ],
        [
          t("用已知结果校对回答", "Check the answer against a known result"),
          t(
            `在官网 ${example.version} 示例中，BB 持 7♠7♥ 面对 BTN 的转牌满池下注，跟注 EV 为 ${example.sevens.call}。如果助手报的是 ${example.check}，它读到的是 BB 过牌之前的策略频率。先把节点对齐。`,
            `In the ${example.version} web study, BB holds 7♠7♥ facing BTN’s pot-sized turn bet. Calling is worth ${example.sevens.call}. If the answer quotes ${example.check}, that is a frequency from BB’s earlier decision. Check the path before interpreting it.`,
          ),
        ],
        [
          t("区分读数和推断", "Separate measurements from hypotheses"),
          t(
            "实际行动 EV 可以回到原解读取。“对手太少诈唬”属于待验证假设。可以要求助手列出要锁定的组合、原频率和预计改变的动作。只有在看过约束与预算后，再决定是否发起新实验。",
            "Action EV can be read from the solution. “The opponent underbluffs” is a hypothesis. Ask for the proposed combos, original frequencies and actions that would change. Review the constraints and budget before starting another experiment.",
          ),
        ],
        [
          t("发给模型的内容", "What leaves the computer"),
          t(
            "本地求解无需模型。选用在线服务后，你的问题和所选研究上下文可能发给模型服务商，也可能产生 API 费用。共享当前视图要单独开启。完成后检查并关闭不再需要的共享与授权。",
            "Local solving requires no model. An online provider may receive your question and the selected study context, and API charges may apply. Current-view sharing is a separate choice. Review and revoke access you no longer need after the session.",
          ),
        ],
      ],
      next: ["mcp/", "equity-vs-ev/", "node-locking/"],
      sources: ["agent", "evidence", "sample"],
    },
    {
      slug: "mcp/",
      section: "ai",
      title: t(
        "通过 MCP 只读接入 AskSolver",
        "Connect a local poker solver to an MCP client",
      ),
      heading: t(
        "用只读权限查询已保存的研究",
        "Read a saved study with an MCP client",
      ),
      description: t(
        "连接 AskSolver DesktopV1 的本机 stdio 服务，核对 capabilities_get、study_list 和 node_inspect，避免误读当前视图。",
        "Set up AskSolver’s local stdio transport. Check permissions with capabilities_get, identify a study with study_list and verify the root with node_inspect.",
      ),
      lead: t(
        "先确认研究能在桌面应用里打开。工作台保持运行，进入「打开研究 → AI 接入」，选择只读。这个权限允许读取可访问的研究。指定 studyId 只限定本次查询，不会把授权范围收窄到一个文件。",
        "Open the study on desktop first. Keep the app running, open AI access under Open study and choose read-only. This grants access to readable studies. Passing a studyId selects a study for a query without restricting the client’s permission to just one file.",
      ),
      parts: [
        [
          t("配置本机 stdio", "Configure local stdio"),
          t(
            "使用经过校验的桌面版及配套 Skill。通过 Skill 的定位脚本找到运行中版本的 app 目录，把下面两个示例路径换成该目录中的实际绝对路径。更新应用后重新定位。启动参数里无需填写令牌。",
            "Use the verified desktop build and matching skill. Use the skill’s locator to find the running version’s app directory. Replace both example paths with absolute paths in that directory. Locate it again after updates. No token is required in the launch arguments.",
          ),
          "stdio",
        ],
        [
          t("先读根节点", "Start at the root"),
          t(
            "连接后列出工具，运行 capabilities_get，确认当前授权。用 study_list 取少量记录，按完整 studyId 和牌面选择研究。调用 node_inspect，传入该 studyId 和空数组 path。核对返回的 board、actor、actions 和 potBb。CLI 中对应的命令名使用点号，例如 node.inspect。",
            "List tools, then run capabilities_get to confirm permissions. Use study_list to fetch a few records. Select by full studyId and board. Call node_inspect with that studyId and an empty path array. Check board, actor, actions and potBb in the result. CLI names use dots, for example node.inspect.",
          ),
          "request",
        ],
        [
          t("识别过期视图", "Detect a stale view"),
          t(
            "若确实需要看屏幕上的组合，另行开启「共享当前视图」。用 view_current 核对 focus 和 revision，再读取响应里的 structuredContent。切换研究时先等选择稳定。停止共享后，解库读取授权仍需单独撤销。",
            "If the question depends on the visible combo, enable current-view sharing separately. Check focus and revision with view_current and inspect structuredContent. Wait for the selection to settle after switching studies. Turning off sharing leaves library read access in place until separately revoked.",
          ),
        ],
        [
          t("何时停下来", "When to stop"),
          t(
            "工具缺失时先重新连接并检查授权。预检、提交计算、约束预览和取消任务需要计算权限。若目的只是读解，保留只读即可。第三方客户端还可能把工具结果交给所配置的模型，接入前先检查它的数据设置。",
            "If a tool is missing, reconnect and check permissions. Preflight, submission, constraint previews and cancellation require compute access. Keep read-only access for inspection. A client may pass tool results to its configured model, so check its data settings before connecting.",
          ),
        ],
      ],
      next: ["ai-poker-analysis/", "strategy-library/", "known-issues/"],
      sources: ["agent", "evidence", "skill"],
    },
    {
      slug: "gpu-memory/",
      section: "hardware",
      title: t(
        "RTX 4060 的 8 GB 显存够跑扑克求解器吗？",
        "Is 8 GB of VRAM enough for a poker solver?",
      ),
      heading: t(
        "8 GB 显存，能放下多大的翻牌树？",
        "Will this flop tree fit in 8 GB of VRAM?",
      ),
      description: t(
        "用 2,348,076 个公开节点的同一棵树对比 FP32、河牌 binary16 与 DCFR 自动布局。解释 GPU 缓冲区、显存余量和预检的区别。",
        "Compare FP32, river binary16 and DCFR layouts on a 2,348,076-node tree. See why a GPU’s advertised memory and the worker budget differ.",
      ),
      lead: t(
        "以 RTX 4060 这类 8 GB 显卡为例，同一棵树可以在一种布局下通过预检，在另一种布局下超出预算。先看计算所需的缓冲区，再算运行时余量。",
        "On an 8 GB GPU such as an RTX 4060, one layout can pass preflight while another exceeds the budget for the very same tree. Start with the buffers the worker needs, then allow for runtime overhead.",
      ),
      parts: [
        [
          t("固定输入", "Hold the game fixed"),
          t(
            "合成测试采用 8♥ 7♦ 2♣，底池 20 bb，有效后手 90 bb，双方分别有 671 和 451 个组合。三条街共 2,348,076 个公开节点。以下为两份指定 Core 源码的预检估算，单位 GiB，1 GiB 为 2³⁰ 字节。",
            "The synthetic test uses 8♥ 7♦ 2♣, 20 bb in the pot, 90 bb behind and 671 versus 451 combos. The three streets have 2,348,076 public nodes. The figures below are buffer estimates from two pinned Core revisions. One GiB is 2³⁰ bytes.",
          ),
          "memory",
        ],
        [
          t("把数字代入预算", "Apply the memory budget"),
          t(
            "假设扣除设备预留后的可用预算为 5.378 GiB。三种配置还需各自加上 0.375 GiB 运行开销。自动布局合计约 4.702 GiB，能通过这道检查。若把上限设为 4 GiB，连这种布局也会被拒绝。",
            "Take a usable budget of 5.378 GiB after the device reserve. Add 0.375 GiB for runtime to each estimate. The automatic layout needs about 4.702 GiB in total and clears this check. Set a 4 GiB cap and even that layout fails.",
          ),
          "budget",
        ],
        [
          t("能推断什么", "What this measures"),
          t(
            "标准布局的 FP32 双表本身需要 8,665,655,152 字节，另有临时区、映射和描述符。旧 binary16 只压缩河牌平均策略。自动布局同时改变了算法和编码。这里只验证容量，没在这棵大树上跑完整求解，不能用它承诺耗时、精度或下载版一定能运行。",
            "The two FP32 tables alone need 8,665,655,152 bytes, before scratch space, maps and descriptors. Legacy binary16 narrows the river average strategy. The automatic layout changes both the algorithm and encoding. This is a capacity check. The large tree was not solved to completion here, so no speed, accuracy or desktop compatibility claim follows.",
          ),
        ],
        [
          t("实际预检失败后", "If your study fails preflight"),
          t(
            "先核对驱动、局面和版本支持，再检查其他程序的显存占用。若要保留完全相同的问题，可以手动选择支持该输入的 CPU 路径。若减少尺度或修改范围，请新建研究并重新预检。链接中的源码实验只用于复核数据，桌面选项以实际版本为准。",
            "Check support for your driver, game and version, then inspect memory used by other programs. To preserve the question, manually select a CPU path that supports the same input. If you change sizes or ranges, save a separate study and rerun preflight. The linked source experiment documents the numbers. Desktop options depend on the installed build.",
          ),
        ],
      ],
      next: ["cpu-vs-gpu/", "study-gpu-benchmark/", "performance/"],
      sources: ["memory", "worker", "legacy"],
    },
    {
      slug: "cpu-vs-gpu/",
      section: "hardware",
      title: t(
        "德州扑克求解器选 CPU 还是 GPU",
        "CPU or GPU for a postflop poker solver?",
      ),
      heading: t(
        "第一手牌该用 CPU 还是 GPU？",
        "Which device should you use for your first solve?",
      ),
      description: t(
        "先看起始街、抽水和硬件限制，再对齐精度与计时终点。用 CPU 首查和 GPU W4 两份实验理解计时边界。",
        "Check starting street, rake and hardware support. Learn how to measure time to a usable result, including verification, save and reopen.",
      ),
      lead: t(
        "初次复盘可以先用 CPU 构建最小的完整研究。准备从翻牌开始、输入符合 GPU Beta 条件时，再比较两条路径花了多久才真正读到策略。",
        "For a first review, start with the smallest complete study on CPU. If you start on the flop and the game meets GPU Beta requirements, compare how long each path takes to return a usable strategy.",
      ),
      parts: [
        [
          t("先确认后端能够接收输入", "Check support before timing"),
          t(
            "CPU 支持从翻牌、转牌或河牌开始。GPU Beta 需要兼容的 NVIDIA 硬件和驱动，适用于受支持的单挑、无抽水、等有效筹码翻牌局面。通过显存预检后，还要核对磁盘、内存和保存方式。",
            "CPU studies can start on the flop, turn or river. GPU Beta requires supported NVIDIA hardware and drivers and an eligible heads-up, rake-free flop with equal effective stacks. After checking VRAM, also check disk space, system memory and output mode.",
          ),
        ],
        [
          t("把计时终点放在第一次查询", "Time the first usable query"),
          t(
            "一次 CPU 3-bet 实验中，首次查到策略从 15.651 秒缩短到 2.401 秒。单看保存，耗时从 13.871 秒缩到 0.661 秒。这里主要改善的是写入阶段。换显卡无法直接解释这样的变化。",
            "In one CPU 3-bet test, time to first query went from 15.651 seconds to 2.401 seconds. Saving alone went from 13.871 seconds to 0.661 seconds. Most of the gain came from writing the result. A faster graphics card would not explain that change.",
          ),
          "timings",
        ],
        [
          t("做一次公平的本机对照", "Design a fair local comparison"),
          t(
            "固定双方范围、下注树、精度目标和存档模式。分开记录建树、训练、独立复核、写盘、重开与首查时间。GPU 串行测试，冷启动和热启动分开。任何一端无法复现同样条件，就把两份记录分别报告。",
            "Keep both ranges, the tree, quality target and save mode fixed. Time construction, training, independent verification, writing, reopening and the first query separately. Run GPU jobs serially and separate cold starts from warm runs. Report unmatched cases separately.",
          ),
        ],
        [
          t("哪些数字不能相除", "When a speed ratio is misleading"),
          t(
            "CPU 保存实验与 GPU W4 研究使用了不同任务和质量约束，无法据此计算 CPU 对 GPU 的加速比。若目标是每晚复盘多手牌，还应另记第二次打开已有解需要多久。",
            "The CPU storage test and the GPU W4 study use different workloads and quality requirements. Dividing their times would give a misleading speedup. If you review several hands each night, measure returning to an existing study separately.",
          ),
        ],
      ],
      next: ["study-gpu-benchmark/", "performance/", "gpu-memory/"],
      sources: ["manual", "cpu", "gpu"],
    },
  ];
}
