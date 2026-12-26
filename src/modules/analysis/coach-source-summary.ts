import { actionLabel as practiceLabel } from "../play/practice-evidence.ts";
import { actionLabel } from "./action-label.ts";
import type { SourcePreview } from "./coach-source.ts";

const fmt = (x: number) => Number(x.toPrecision(9));
export function sourceSummary(p: SourcePreview["packet"], en: boolean) {
  const t = (zh: string, eng: string) => (en ? eng : zh);
  if (p.kind === "range") {
    const side = (name: "oop" | "ip") => {
      const s = p[name];
      return [
        name.toUpperCase() + " " + p.seats[name],
        t("组合 ", "Combos ") + s.inputCount + " → " + s.effectiveCount,
        t("加权 ", "Weighted ") +
          fmt(s.inputWeight) +
          " → " +
          fmt(s.effectiveWeight),
      ].join(" · ");
    };
    return [
      "Range Studio · " + p.table + " · " + p.line + " · " + p.board.join(" "),
      t("底池 ", "Pot ") +
        p.potCbb / 100 +
        t(" bb · 有效后手 ", " bb · Effective stack ") +
        p.stackCbb / 100 +
        t(" bb · 无前注及抽水", " bb · No ante or rake"),
      side("oop"),
      side("ip"),
      t("兼容组合对 ", "Compatible pairs ") +
        p.compatiblePairs +
        t(" · 联合权重 ", " · Joint weight ") +
        fmt(p.jointMass),
      t(
        "已排除公共牌和双方手牌冲突。输入范围尚未求解，不能据此判断行动 EV。",
        "Excludes board and hand conflicts. These input ranges have no solved action EV.",
      ),
    ].join("\n");
  }
  const r = p.review,
    l = r.actual;
  const label = (name: string) => {
    const [kind, value] = name.split(":");
    const verb =
      kind.charAt(0).toUpperCase() + kind.slice(1).replace("-to", "");
    return actionLabel(
      value ? verb + "(" + value + ")" : verb,
      undefined,
      en ? "en" : "zh-CN",
    );
  };
  return [
    t("完局练习 · 第 ", "Completed hand · Decision ") +
      (r.decision + 1) +
      t(" 个决定 · ", " · ") +
      (r.hero ? "IP" : "OOP") +
      " " +
      r.combo +
      " · " +
      r.board.join(" "),
    t("可争夺底池 ", "Contestable pot ") +
      l.contestablePotCbb / 100 +
      t(" bb · 待跟 ", " bb · To call ") +
      l.callCbb / 100 +
      t(" bb · 实际 ", " bb · Played ") +
      label(practiceLabel(l)) +
      t(" · 本次投入 ", " · Added ") +
      l.addedCbb / 100 +
      " bb",
    ...(l.uncallableCbb
      ? [t("不可跟注 ", "Uncallable ") + l.uncallableCbb / 100 + " bb"]
      : []),
    ...r.actions.map(
      (a) =>
        label(a.label) +
        " · " +
        fmt(a.frequency * 100) +
        "% · EV " +
        (a.evBb === null ? t("不可用", "unavailable") : fmt(a.evBb) + " bb"),
    ),
    t("覆盖 ", "Coverage ") +
      r.coverage +
      t(" · 质量 ", " · Quality ") +
      r.quality.state +
      " · " +
      (r.gapBb === null
        ? t("缺少可比 EV", "No comparable EV")
        : t("单步 EV 差 ", "Step EV gap ") + fmt(r.gapBb) + " bb"),
    r.lossBb === null
      ? t("该步不判为明确失误。原因 ", "No clear error assigned. Reason ") +
        r.reason
      : t("本步可计差额 ", "Rated gap ") +
        fmt(r.lossBb) +
        t(" bb，不能跨步相加。", " bb. Do not add across steps."),
    ...(r.study
      ? [
          t("研究 ", "Study ") +
            r.study.studyId.slice(0, 12) +
            (r.path ? t(" · 路径 ", " · Path ") + JSON.stringify(r.path) : ""),
        ]
      : []),
  ].join("\n");
}
