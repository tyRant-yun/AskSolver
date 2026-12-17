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
      "手工教学输入，不是标准范围或已解策略。只研究一个河牌节点：OOP 可下注半池，IP 不主动下注，双方不加注。",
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
      "手工研究输入，非理论标准范围；转牌→河牌，每方一个固定下注尺寸。小范围，默认100次/2秒预算，结果质量以真实计算为准。",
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
      "仅设座位与行动线，双方范围留空。输入自己的翻后范围、底池和有效后手。",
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
    description: "仅设座位与行动线，双方范围留空。SB 翻前主动、翻后先行动。",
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
      "完整1326组合原始输入；当前公牌自动阻断。当前街可编辑多尺度树，后续仅过牌摊牌；2GiB/600秒预检，可能超预算，保留完整输入。",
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
