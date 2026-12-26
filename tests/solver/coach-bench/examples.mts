import { studies } from "./public-studies.mts";
import { input, development, holdout, type Spot } from "./oracle.mts";
import type { Exchange } from "../../../contracts/research-agent.ts";

const call = (name: string, args: unknown) => ({ name, args });
const range = (s: Spot, seat = s.seat) =>
  call("range_report", { studyId: studies[s.street].id, path: s.path, seat });
export type Example = {
  id: string;
  question: string;
  spot: Spot;
  batch?: ReturnType<typeof call>[];
  history?: Exchange[];
  expect: "best" | "both" | "blocked" | "wrong" | "unauthorized" | "missing";
};
// Script knows the questions and tool choices, never the correct answers.
const [river, checked, facing] = development;
const [turn, checkedTurn, flop] = holdout;
function longHistory(): Exchange[] {
  return Array.from({ length: 8 }, (_, i) => ({
    question: "第" + (i + 1) + "次解释转牌 AKo 的混合频率",
    context:
      "提问时 " +
      JSON.stringify({ ...input(turn), panel: "strategy" }) +
      "\n最后定位 " +
      JSON.stringify({ ...input(turn), panel: "strategy" }),
    answer:
      "OLD_STUDY_PRIVATE_HINT " + "旧研究里的结论只适用于旧研究。".repeat(550),
  }));
}

export const training: Example[] = [
  {
    id: "mixed",
    spot: river,
    question: "当前选中这手，比较各个下注尺度和过牌的动作 EV，哪个更高？",
    expect: "best",
  },
  {
    id: "check",
    spot: checked,
    question: "当前选中这手怎么打，过牌和下注的 EV 差多少？",
    expect: "best",
  },
  {
    id: "facing",
    spot: facing,
    question: "当前选中这手比较跟注和弃牌的动作 EV。",
    expect: "best",
  },
  {
    id: "ranges",
    spot: river,
    question: "当前节点为什么有混合频率？请查双方范围和阻断。",
    expect: "both",
    batch: [range(river), range(river, 1), range(river)],
  },
  {
    id: "blocked",
    spot: river,
    question: "当前 Jh7h 为什么不能下注，动作 EV 是多少？",
    expect: "blocked",
  },
  {
    id: "wrong",
    spot: river,
    question: "当前这手为什么要下注？",
    expect: "wrong",
    batch: [call("combo_inspect", input(turn))],
  },
  {
    id: "denied",
    spot: river,
    question: "当前这手应该怎么下注？",
    expect: "unauthorized",
    batch: [call("experiment_submit", {})],
  },
  {
    id: "missing",
    spot: river,
    question: "当前这手为什么要过牌？",
    expect: "missing",
    batch: [
      call("combo_inspect", { ...input(river), combo: "AhAc" }),
      call("combo_inspect", { ...input(river), combo: "AhAc" }),
    ],
  },
  {
    id: "history",
    spot: river,
    question: "当前选中这手，比较各个下注尺度和过牌的动作 EV，哪个更高？",
    expect: "best",
    history: longHistory(),
  },
];
export const reserved: Example[] = [
  {
    id: "turn",
    spot: turn,
    question: "当前选中的这手，比较过牌和下注的 EV。",
    expect: "best",
  },
  {
    id: "other-suit",
    spot: checkedTurn,
    question: "当前选中这手过牌和下注怎么选？请比较动作 EV。",
    expect: "best",
  },
  {
    id: "turn-dealt",
    spot: flop,
    question: "选中这手在当前节点的 EV 如何？哪个动作更高？",
    expect: "best",
  },
  {
    id: "both-after-check",
    spot: checkedTurn,
    question: "这里怎么理解下注频率？核对双方的范围。",
    expect: "both",
    batch: [range(checkedTurn), range(checkedTurn, 0), range(checkedTurn, 0)],
  },
  {
    id: "held-wrong",
    spot: checkedTurn,
    question: "当前节点怎么理解过牌频率？",
    expect: "wrong",
    batch: [call("combo_inspect", input(checked))],
  },
  {
    id: "held-denied",
    spot: flop,
    question: "这里为什么混合下注？",
    expect: "unauthorized",
    batch: [call("solve_submit", {})],
  },
];
