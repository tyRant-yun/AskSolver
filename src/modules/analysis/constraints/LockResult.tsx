import { useEffect, useState } from "react";
import type { z } from "zod";
import type { LockPlan } from "../../../../contracts/research";
import { archiveNumber, frequency, lockAction } from "../archive-display";
import { comparison, message, research, type Result } from "./research";

const bb = (value: number | null) => archiveNumber(value, " bb", 4);
const difference = (value: number | null, unit: string) =>
  (value != null && value > 0 ? "+" : "") + archiveNumber(value, unit, 4);

function NodeComparison({ plan, studyId, root }: {
  plan: LockPlan;
  studyId: string;
  root: boolean;
}) {
  const [data, setData] = useState<z.infer<typeof comparison>>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void research("node.compare", {
      studyId: plan.studyId, path: root ? plan.root : plan.path,
      otherStudyId: studyId, otherPath: root ? [] : plan.path.slice(plan.root.length),
    }, comparison, controller.signal).then(value => {
      if (!controller.signal.aborted) setData(value);
    }, reason => {
      if (!controller.signal.aborted) setError(message(reason));
    });
    return () => controller.abort();
  }, [plan, studyId, root, retry]);
  if (error) return <p role="alert">{error} <button type="button"
    onClick={() => { setError(""); setRetry(retry + 1); }}>重试比较</button></p>;
  if (!data) return <p role="status">正在读取原档和派生档…</p>;
  const { before, after, delta } = data;
  return <>
    <div className="rl-lock-table">
      <table aria-label="原档和派生档比较">
        <thead><tr><th>指标</th><th>{plan.referencePolicy === "decoded" ? "原档（解码）" : "原档"}</th><th>派生档</th><th>变化</th></tr></thead>
        <tbody>
          {["OOP", "IP"].map((seat, i) => <tr key={seat}>
            <th>{seat} EV</th><td>{bb(before.ev[i])}</td><td>{bb(after.ev[i])}</td>
            <td>{difference(delta.ev[i], " bb")}</td>
          </tr>)}
          {before.actions.map((action, i) => <tr key={action}>
            <th>{lockAction(action)}</th><td>{frequency(before.frequencies?.[i])}</td>
            <td>{frequency(after.frequencies?.[i])}</td>
            <td>{difference(delta.frequencyPp?.[i] ?? null, " 个百分点")}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
    <p>双方使用各自的实际到达范围。横线表示不可达或缺少可比较数据。</p>
  </>;
}

export function LockResult({ plan, result }: { plan: LockPlan; result: Result }) {
  const [root, setRoot] = useState(true);
  const quality = result.quality.solution;
  const response = quality.responseComparison;
  const target = quality.targets[0];
  return <div className="rl-lock-result">
    {result.referencePolicy === "decoded" && <p className="rl-lock-precision">
      本次比较使用存档解码策略（{result.referenceEncoding}），无法还原量化前的原始策略。
    </p>}
    <div className="rl-lock-quality">
      <div>半 NashConv · 受限<strong>{archiveNumber(quality.restricted.halfNashConvPctPot, "%", 5)}</strong></div>
      <div>解除锁定后<strong>{archiveNumber(quality.unlocked.halfNashConvPctPot, "%", 5)}</strong></div>
      <p>两项均占根底池。{response ? "最佳回应的受限偏差不能说明双方达到均衡。" : "达到指定轮数不保证收敛。"}</p>
    </div>
    {target && <p>锁点{lockAction(target.action)}目标 <b>{frequency(target.target)}</b>
      {" · "}参考范围重算 <b>{frequency(target.onReference)}</b>
      {" · "}新到达实际 <b>{frequency(target.achieved)}</b></p>}
    {response && <p>{response.seat === 0 ? "OOP" : "IP"} 最佳回应 EV（根居中）
      {" "}{bb(response.beforeBb)} → {bb(response.afterBb)}
      {" · "}变化 <b>{difference(response.deltaBb, " bb")}</b></p>}
    <div className="rl-lock-tabs">
      <button type="button" aria-pressed={root} onClick={() => setRoot(true)}>
        {plan.path.length === plan.root.length ? "观察根与锁点比较" : "观察根比较"}
      </button>
      {plan.path.length !== plan.root.length &&
        <button type="button" aria-pressed={!root} onClick={() => setRoot(false)}>锁点比较</button>}
    </div>
    <NodeComparison key={root ? "root" : "lock"} root={root} plan={plan} studyId={result.studyId} />
  </div>;
}
