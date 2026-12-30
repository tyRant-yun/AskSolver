import { example } from "./case-readings.mjs";

// Only reviewed labels and figures enter these templates. No URL or query input.
const table = (title, labels, rows) => `<figure class="read-table"><table>
<caption>${title}</caption><thead><tr>${labels.map((x) => `<th scope="col">${x}</th>`).join("")}</tr></thead>
<tbody>${rows.map(([name, ...cells]) => `<tr><th scope="row">${name}</th>${cells.map((x) => `<td>${x}</td>`).join("")}</tr>`).join("")}</tbody></table></figure>`;

const pre = (code) => `<pre tabindex="0"><code>${code}</code></pre>`;
const call =
  "../sandbox/?case=astra&amp;node=1-1-ac-0-2&amp;combo=7s7h&amp;compare=9s9d";

const buffers = [
  ["FP32", 9081755236],
  ["River binary16", 6930578208],
  ["DCFR · Auto v2", 4645962116],
];
function capacity(t) {
  const radio = [4 * 2 ** 30, 5774516224, 8 * 2 ** 30];
  return `<fieldset class="read-budget"><legend>${t("切换有效预算，比较预计需求", "Compare demand at three usable budgets")}</legend>
${radio.map((bytes, i) => `<input id="b${i}" type="radio" name="budget"${i === 1 ? " checked" : ""}><label for="b${i}">${Number((bytes / 2 ** 30).toFixed(3))} GiB</label>`).join("")}
${radio
  .map(
    (bytes, i) =>
      `<div class="result-${i}">${buffers
        .map(([name, buf]) => {
          const needed = buf + 384 * 2 ** 20,
            fit = needed <= bytes;
          return `<div class="read-meter${fit ? " fits" : ""}"><div><b>${name}</b> ${(needed / 2 ** 30).toFixed(3)} GiB</div><span>${fit ? t("预算内", "Fits") : t("超预算", "Over budget")}</span><meter min="0" max="10" value="${needed / 2 ** 30}" aria-label="${name} GiB"></meter></div>`;
        })
        .join("")}</div>`,
  )
  .join("")}
<small>${t("三项都含 384 MiB 运行开销，条长按 10 GiB 标尺绘制。仅演示容量计算，未读取你的设备。", "Each bar includes the 384 MiB runtime allowance on a 10 GiB scale. This example does not read your GPU.")}</small></fieldset>`;
}

export function block(id, t) {
  const link = (url, text) =>
    `<a class="read-action" href="${url}">${text} <span aria-hidden="true">↗</span></a>`;
  switch (id) {
    case "checklist":
      return table(
        t("一次试用记录", "One trial run"),
        t(["检查项", "用什么核对"], ["Check", "What to verify"]),
        [
          [
            t("范围", "Ranges"),
            t(
              "能否单独修改一个花色组合的权重？",
              "Can you adjust one suited combo’s weight?",
            ),
          ],
          [
            t("行动树", "Tree"),
            t(
              "计划中的合法下注尺度是否保留？",
              "Did every legal size in your plan survive?",
            ),
          ],
          [
            t("策略", "Policy"),
            t(
              "能否区分下注频率和每个行动的 EV？",
              "Can you see frequency and EV for each action separately?",
            ),
          ],
          [
            t("重开", "Reopen"),
            t(
              "能否回到同一节点并确认策略来源？",
              "Can you return to the same node and identify the source?",
            ),
          ],
        ],
      );
    case "workflow":
      return (
        table(
          t("同一问题的两种起点", "Two ways to start"),
          t(
            ["步骤", "预计算查库", "本地重算"],
            ["Step", "Saved solution", "Local solve"],
          ),
          [
            [
              t("输入", "Inputs"),
              t("选择已覆盖的局面", "Find an available spot"),
              t("设置范围、底池、后手", "Enter ranges, pot and stacks"),
            ],
            [
              t("行动", "Actions"),
              t("浏览原树的尺度", "Use the saved sizes"),
              t("建树并检查合法尺度", "Build and verify your tree"),
            ],
            [
              t("耗时", "Time"),
              t("找到后即可查看", "Read after lookup"),
              t("包括计算与保存", "Allow for solving and saving"),
            ],
          ],
        ) + link("../quick-start/", t("复制双方范围", "Copy both ranges"))
      );
    case "wizard":
      return table(
        t("按任务比较", "Compare by task"),
        t(
          ["问题", "AskSolver", "GTO Wizard"],
          ["Task", "AskSolver", "GTO Wizard"],
        ),
        [
          [
            t("直接查解", "Lookup"),
            t(
              "网页固定示例或本地研究库",
              "Fixed web example or local archives",
            ),
            t("选择预计算解", "Browse presolved spots"),
          ],
          [
            t("自定义", "Custom spot"),
            t("Windows 本地建树并计算", "Build and solve locally on Windows"),
            t(
              "在 Solution Builder 编辑范围、后手和行动树",
              "Edit ranges, stacks and tree in Solution Builder",
            ),
          ],
          [
            t("研究偏离", "Deviation"),
            t(
              "核对可用的河牌派生或受限实验",
              "Check river and bounded-study support",
            ),
            t(
              "在自定义解中使用 Nodelocking",
              "Nodelocking in custom solutions",
            ),
          ],
        ],
      );
    case "record":
      return pre(
        t(
          "研究 A · HU 3-bet · BB 对 BTN · Q♠ 8♥ 4♦\n初始底池 20 bb · 有效后手 90 bb\n范围文件 / 输入摘要 / 抽水规则\n行动树 / 后端 / 精度目标 / 实际误差\n存档模式 / 版本 / 复核结果 / 首查时间\n对照 B 只改了什么？",
          "Study A · HU 3-bet · BB vs BTN · Q♠ 8♥ 4♦\nStarting pot 20 bb · 90 bb behind\nRange file / input hash / rake\nTree / backend / target / measured error\nArchive mode / build / audit / first query\nWhat changed in B?",
        ),
      );
    case "defense":
      return (
        table(
          t("BB 过牌，BTN 打满池", "BB checks, BTN bets pot") +
            " · " +
            example.version,
          t(
            ["BB", "权益", "跟注 EV", "弃牌 EV"],
            ["BB", "Equity", "Call EV", "Fold EV"],
          ),
          [
            [
              "7♠7♥",
              example.sevens.equity,
              example.sevens.call,
              example.sevens.fold,
            ],
            [
              "9♠9♦",
              example.nines.equity,
              example.nines.call,
              example.nines.fold,
            ],
          ],
        ) +
        link(call, t("在原解中对照这两手牌", "Compare both hands in the study"))
      );
    case "mix":
      return (
        table(
          "7♠7♥ · Q♠ 8♥ 4♦ A♣ · " + example.version,
          t(["行动", "EV"], ["Action", "EV"]),
          [
            [t("过牌", "Check"), example.checkEV],
            [t("下注 40% 底池", "Bet 40% pot"), example.betEV],
          ],
        ) +
        link(
          "../sandbox/?case=astra&amp;node=1-1-ac&amp;combo=7s7h",
          t("核对原始频率与 EV", "Inspect the action values"),
        )
      );
    case "lock":
      return table(
        t("实验记录", "Experiment record"),
        t(["基准", "变体"], ["Baseline", "Variant"]),
        [
          [
            t("研究标识与行动路径", "Study ID and action path"),
            t("保留相同路径与席位", "Keep path and actor fixed"),
          ],
          [
            t("KJ 各花色的原始频率", "Original KJ mix by suit"),
            t(
              "指定可达组合和锁定比例",
              "Specify reachable combos and target mix",
            ),
          ],
          [
            t("对九的跟注 EV 减弃牌 EV", "Call EV minus fold EV for nines"),
            t("相同组合、同一计量单位", "Use identical cards and units"),
          ],
        ],
      );
    case "prompt":
      return (
        `<blockquote>${t(
          "请只读当前研究。先列出牌面、席位和完整行动线。如果我在 BB 持 7♠7♥，转牌过牌后面对满池下注，请列出跟注与弃牌的 EV、单位和来源。哪些是原解读数？关于河牌的哪些解释仍需验证？找不到对应节点时请停下来。",
          "Read the study without changing it. Identify the board, seat and full action line. With 7♠7♥ in the big blind, I checked the turn and faced a pot-sized bet. Give call and fold EVs, units and source. Which values come from the solution? Which river explanations need testing? Stop if you cannot locate the decision.",
        )}</blockquote>` +
        link(call, t("打开可核对的牌局", "Open the reference hand"))
      );
    case "stdio":
      return pre(
        JSON.stringify(
          {
            mcpServers: {
              asksolver: {
                command: "C:\\AskSolver\\node.exe",
                args: ["C:\\AskSolver\\research.cjs", "mcp"],
              },
            },
          },
          null,
          2,
        ),
      );
    case "request":
      return pre(
        'study_list    {"offset":0,"limit":5}\nnode_inspect  {"studyId":"' +
          t("替换为完整标识", "REPLACE_WITH_FULL_ID") +
          '","path":[]}',
      );
    case "memory":
      return table(
        t("预估 GPU 缓冲区", "Estimated GPU buffers"),
        [t("布局", "Layout"), t("字节", "Bytes"), "GiB"],
        buffers.map(([key, bytes]) => [
          key,
          bytes.toLocaleString("en-US"),
          (bytes / 2 ** 30).toFixed(3),
        ]),
      );
    case "budget":
      return capacity(t);
    case "timings":
      return (
        table(
          t(
            "同一 CPU 实验 · 单次引擎计时",
            "Same CPU experiment · one engine measurement",
          ),
          t(
            ["阶段", "原流程", "快速保存"],
            ["Endpoint", "Original", "Fast save"],
          ),
          [
            [t("仅保存", "Save only"), "13.871 s", "0.661 s"],
            [t("派发至首查", "Dispatch to first query"), "15.651 s", "2.401 s"],
          ],
        ) +
        link(
          "../performance/",
          t("查看计时条件", "Check the timing conditions"),
        )
      );
    default:
      throw new Error("Unknown reading block: " + id);
  }
}
