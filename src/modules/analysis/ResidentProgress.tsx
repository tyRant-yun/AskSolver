import { setupLabel } from "../../i18n/study-setup";
import { useEffect, useState } from "react";
import type { ResidentProgress } from "../../../runtime/engines/resident-progress";
import s from "./ResidentFlopPanel.module.css";

const names = () => ({
  evaluate: setupLabel("从冻结策略计算 EV 并转存研究档"),
  preflight: setupLabel("检查行动树和显存"),
  prepare: setupLabel("构建行动树，准备 GPU"),
  train: setupLabel("GPU 迭代中"),
  save: setupLabel("写入策略存档"),
  audit: setupLabel("正在逐块校验存档字节"),
  recover: setupLabel("写入未完成，正在保留可恢复策略"),
  verify: setupLabel("核对求解回执与存档数据"),
  open: setupLabel("正在打开研究工作台"),
});
function elapsed(start: number) {
  const seconds = Math.floor((performance.now() - start) / 1000);
  return [Math.floor(seconds / 60), seconds % 60]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
}
export function ResidentProgressPanel({
  state,
  started,
  directFull = false,
}: {
  directFull?: boolean;
  state: ResidentProgress;
  started: number;
}) {
  const [clock, setClock] = useState(() => elapsed(started));
  useEffect(() => {
    const timer = window.setInterval(() => setClock(elapsed(started)), 500);
    return () => window.clearInterval(timer);
  }, [started]);
  const { stage, rounds, limit, nodes, reachedTarget } = state;
  const preparing = stage === "preflight" || stage === "prepare";
  const training = stage === "train";
  const measured=training||stage==="evaluate";
  const units = stage === "evaluate" ? setupLabel(" 组") : setupLabel(" 轮");
  const percent = Math.floor((100 * rounds) / limit);
  return (
    <section
      className={s.progress}
      aria-label={setupLabel("GPU 求解进度")}
      data-stage={stage}
    >
      <div>
        <strong role="status">
          {training && rounds === limit
            ? setupLabel("检查末轮结果")
            : directFull && stage === "save"
              ? setupLabel("物理复验与写入 Full 研究档")
              : names()[stage]}
        </strong>
        <span>{setupLabel("已用 ")}{clock}</span>
      </div>
      <div
        className={s.track}
        role="progressbar"
        aria-label={stage === "evaluate" ? setupLabel("整树转存进度") : setupLabel("GPU 迭代进度")}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={measured ? rounds : undefined}
        aria-valuetext={
          !measured ? names()[stage] : rounds + " / " + limit + units
        }
      >
        <i
          style={
            !measured ? undefined : { width: (rounds / limit) * 100 + "%" }
          }
        />
      </div>
      <div>
        <span>
          {nodes ? nodes.toLocaleString() + setupLabel(" 个节点") : stage === "evaluate" ? setupLabel("GPU 训练已完成") : setupLabel("正在读取设备信息")}
        </span>
        <b>
          {reachedTarget ? setupLabel("GPU 检查达标 · ") : ""}
          {preparing ? setupLabel("上限 ") + limit + setupLabel(" 轮") : measured ? rounds + " / " + limit + units : setupLabel("训练已完成 ") + rounds + setupLabel(" 轮")}
          {training && rounds < limit && " · " + percent + "%"}
        </b>
      </div>
    </section>
  );
}
