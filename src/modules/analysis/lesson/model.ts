import type { LessonDetail } from "../../../../contracts/research-lesson.ts";
// Trusted application projection. No callbacks, live selection, secrets, model
// text, HTML, targets or solver references are accepted from a model.
export const cardLabels = {
  "action-ev": "行动 EV",
  frequency: "组合与范围频率",
  equity: "权益分布",
  chance: "公共牌报告",
  contributions: "EV 构成",
  line:"到达率",
  response:"对手回应",
  range: "范围权重",
} as const;
export type CardKind = keyof typeof cardLabels;
export type Opening =
  | "inline"
  | "pending"
  | "denied"
  | "stale"
  | "failed"
  | "cancelled"
  | "rendered";
export const openingLabels: Record<Opening, string> = {
  inline: "仅在回答中展示",
  pending: "等待工作台确认",
  denied: "未获打开权限，保留原图卡",
  stale: "位置已变，保留回答时的快照",
  failed: "未确认打开，请核对工作台",
  cancelled: "已取消打开",
  rendered: "已确认工作台位置",
};
export type LessonRow = Readonly<{
  reference: number;
  label: string;
  display: string;
  value: number;
  raw: number;
  unit: string;
  percentile?: number;
  detail?: LessonDetail;
  receipt?: string;
  operation: string;
}>;
export type LessonCard = Readonly<{
  kind: CardKind;
  rows: readonly LessonRow[];
  canOpen: boolean;
}>;
export type LessonSnapshot = Readonly<{
  layout?: "guided";
  board: readonly string[];
  seat: 0 | 1;
  combo?: string;
  path: readonly (string | number)[];
  cards: readonly LessonCard[];
  references: readonly LessonRow[];
}>;
