import { handClasses } from "../study/domain";
import { makePreflopContext } from "./preflop-table-context";
import { initialStudyDraft } from "./study-draft";
export type StudyDraft = typeof initialStudyDraft;
export type StudyTemplate = {
  id: string;
  name: string;
  description: string;
  input: Partial<StudyDraft>;
};
export const studyTemplates: StudyTemplate[] = [
  {
    id: "guided-river",
    name: "入门 · 河牌小范围",
    description:
      "教学输入 · OOP 半池 · 无加注",
    input: {
      name: "入门河牌研究",
      model: "compressed",
      board: "2c 3d 7h 9s Jc",
      pot: "2",
      stack: "10",
      oop: "AcAd:100\nQcQd:50",
      ip: "KcKd:100",
      streetMenus: {
        flop: [
          { bet: "", raise: "" },
          { bet: "", raise: "" },
        ],
        turn: [
          { bet: "", raise: "" },
          { bet: "", raise: "" },
        ],
        river: [
          { bet: "50%", raise: "@0:" },
          { bet: "", raise: "@0:" },
        ],
      },
      maxSeconds: "2",
      maxIterations: "1000",
      targetQuality: "0.1",
    },
  },
  {
    id: "guided-turn",
    name: "入门 · 转牌小范围",
    description:
      "教学输入 · 转牌至河牌 · 固定下注",
    input: {
      name: "入门转牌研究",
      model: "turn",
      board: "Ac 9h 7d 4c",
      pot: "2",
      stack: "10",
      oop: "AA:37.125\nQhQd:50.125",
      ip: "KhKd:70\nJhTh:25.125",
      turnOop: "1",
      turnIp: "1",
      riverOop: "1",
      riverIp: "1",
      maxSeconds: "2",
      maxIterations: "100",
      targetQuality: "0.1",
    },
  },
  {
    id: "6max-btn-bb",
    name: "6-max · BTN 开池 / BB 跟注",
    description:
      "BB 先行动 · 双方范围留空",
    input: {
      name: "6-max BTN vs BB · 单次加注底池",
      preflopTableContext: JSON.stringify({
        ...makePreflopContext("6max"),
        line: "open-call",
      }),
      oop: "",
      ip: "",
    },
  },
  {
    id: "6max-btn-sb-3bet",
    name: "6-max · BTN 开池 / SB 3-bet / BTN 跟注",
    description: "SB 先行动 · 双方范围留空",
    input: {
      name: "6-max BTN vs SB · 3-bet 底池",
      preflopTableContext: JSON.stringify({
        ...makePreflopContext("6max"),
        seats: ["BTN", "SB"],
        line: "open-3bet-call",
      }),
      oop: "",
      ip: "",
    },
  },
  {
    id: "custom-wide",
    name: "自定义 · 完整范围",
    description:
      "1326 个原始组合/方 · 后续街过牌摊牌",
    input: {
      name: "完整范围自定义研究",
      model: "postflop",
      board: "9h 8h 2c",
      pot: "5",
      stack: "97.5",
      oop: handClasses.map((v) => v.label).join(" "),
      ip: handClasses.map((v) => v.label).join(" "),
      treeText: "下注 50%\n下注 100%\n过牌 > 下注 50%",
      turnOop: "0",
      turnIp: "0",
      riverOop: "0",
      riverIp: "0",
      maxSeconds: "600",
      maxIterations: "100000",
      targetQuality: "0.1",
    },
  },
];
