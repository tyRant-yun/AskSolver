import { useEffect, useState } from "react";
import type { ResidentProgress } from "../../../runtime/engines/resident-progress";
import s from "./ResidentFlopPanel.module.css";

const names = {
  evaluate: "从冻结策略计算 EV 并转存研究档",
  preflight: "检查行动树和显存",
  prepare: "构建行动树，准备 GPU",
  train: "GPU 迭代中",
  save: "写入策略存档",
  audit: "正在逐块校验 Full 存档字节",
  recover: "Full 写入未完成，正在保留可恢复策略",
  verify: "核对求解回执与存档数据",
  open: "正在打开研究工作台",
};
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
  const units = stage === "evaluate" ? " 组" : " 轮";
  const percent = Math.floor((100 * rounds) / limit);
  return (
    <section
      className={s.progress}
      aria-label="GPU 求解进度"
      data-stage={stage}
    >
      <div>
        <strong role="status">
          {training && rounds === limit
            ? "检查末轮结果"
            : directFull && stage === "save"
              ? "物理复验与写入 Full 研究档"
              : names[stage]}
        </strong>
        <span>已用 {clock}</span>
      </div>
      <div
        className={s.track}
        role="progressbar"
        aria-label={stage === "evaluate" ? "整树转存进度" : "GPU 迭代进度"}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={preparing ? undefined : rounds}
        aria-valuetext={
          preparing ? names[stage] : rounds + " / " + limit + units
        }
      >
        <i
          style={
            preparing ? undefined : { width: (rounds / limit) * 100 + "%" }
          }
        />
      </div>
      <div>
        <span>
          {nodes ? nodes.toLocaleString() + " 个节点" : stage === "evaluate" ? "GPU 训练已完成" : "正在读取设备信息"}
        </span>
        <b>
          {reachedTarget ? "GPU 检查达标 · " : ""}
          {preparing ? "上限 " + limit + " 轮" : rounds + " / " + limit + units}
          {training && rounds < limit && " · " + percent + "%"}
        </b>
      </div>
    </section>
  );
}
