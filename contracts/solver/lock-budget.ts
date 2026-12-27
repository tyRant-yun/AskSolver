import { z } from "zod";

const release = ["释放内存或等其他作业结束后重试。", "Free memory or wait for other jobs to finish."];
const narrower = ["把观察根移到更靠近锁点的决策。", "Move the observation root closer to the lock."];
const rounds = ["可减少轮数并重新预览。较少轮数可能无法达到收敛目标。", "Preview fewer rounds. The solve may miss its convergence target."];
const disk = ["检查研究库和临时目录的可用空间。", "Check free space in the study library and temporary folder."];
const reasons = {
  "reader-index":["bytes","读档索引与运行环境","Reader index and runtime",...release],
  "reader-template":["bytes","读档共享树模板","Shared archive tree",...release],
  window:["bytes","窗口工作内存","Window working memory","可释放内存，或把观察根移近锁点。","Free memory or move the observation root closer to the lock."],
  "window-nodes":["nodes","窗口节点数","Window nodes",...narrower],
  "window-depth":["depth","窗口深度","Window depth",...narrower],
  "window-pairs":["pairs","节点与组合对数量","Node and hand pairs",...narrower],
  "pair-rounds":["work","组合对与轮数乘积","Hand pair iterations",...rounds],
  "node-rounds":["work","节点与轮数乘积","Node iterations",...rounds],
  "paired-work":["work","配对计算量","Paired work",
    "可把观察根移近锁点，或在扫描时减少情景。仅双方重求可减少轮数，可能无法达到收敛目标。",
    "Move the observation root closer to the lock or scan fewer scenarios. Only a two-sided solve can use fewer rounds and may miss its target."],
  report:["bytes","配对观察报告","Paired observation report","减少额外观察点，或分开研究不同锁点。","Remove extra observations or study separate locks in different runs."],
  request:["bytes","锁定输入","Lock input","减少手工约束或拆分假设，再预览。","Reduce manual constraints or preview separate hypotheses."],
  output:["bytes","求解回执","Worker response","减少观察点或手工约束。","Reduce the observations or manual constraints."],
  deadline:["ms","计算超时","Calculation deadline","检查机器负载，或在更小的窗口重试。","Check system load or retry with a smaller window."],
  "disk-sample":["unknown","无法核实可用磁盘空间","Cannot verify free disk space",...disk],
  storage:["bytes","研究库容量","Library capacity",...disk],
  disk:["bytes","可用磁盘空间","Free disk space",...disk],
  ram:["bytes","可用物理内存","Available RAM",...release],
  commit:["bytes","系统提交余量","System commit headroom",...release],
  "process-commit":["bytes","进程内存限额","Process commit limit",...narrower],
  "job-commit":["bytes","作业内存限额","Job commit limit",...release],
  reservation:["bytes","并发预留后的余量","Unreserved memory",...release],
  ceiling:["bytes","设置的内存上限","Configured memory limit","检查设置的上限，或缩小观察窗口。","Check the configured limit or use a smaller window."],
  cpu:["threads","可用 CPU 线程","Available CPU threads","请等正在运行的计算完成。","Wait for active computations to finish."],
  vram:["bytes","可用显存","Available GPU memory","请先释放显存。","Free GPU memory before retrying."],
  "host-sample":["unknown","无法核实可用资源","Resource sampling unavailable","请检查桌面资源监测状态后再预览。","Check desktop resource monitoring before previewing again."],
  allocation:["unknown","分配工作内存失败","Memory allocation failed",...release],
} as const;

export type LockLimitStage = keyof typeof reasons;
type Stage = LockLimitStage;
export const lockUnit=(stage:Stage)=>reasons[stage][0];
const count=z.number().int().nonnegative().safe();
export const lockLimitDetail=z.strictObject({
  stage:z.enum(Object.keys(reasons) as [Stage,...Stage[]]),
  unit:z.enum(["bytes","nodes","depth","pairs","work","ms","threads","unknown"]),
  required:count.nullable(), limit:count.nullable(), partial:z.literal(true).optional(),
}).refine(d=>d.unit===reasons[d.stage][0] && (d.unit==="unknown" ?
  d.required===null&&d.limit===null&&!d.partial :
  d.required!==null&&d.limit!==null&&(d.stage==="deadline"?d.required>=d.limit:d.required>d.limit)));
export type LockLimitDetail=z.infer<typeof lockLimitDetail>;

export function lockLimitText(detail: LockLimitDetail, en: boolean) {
  const parts = reasons[detail.stage];
  const name = parts[en?2:1], tip = parts[en?4:3];
  if (detail.required===null || detail.limit===null) return name+" · "+tip;
  const quantity=(n:number)=>{
    if(detail.unit==="bytes" && n >= 1048576){
      return (n/1048576).toLocaleString(en?"en-US":"zh-CN",{maximumFractionDigits:2})+" MiB";
    }
    const suffix=detail.unit==="bytes"?" B":detail.unit==="ms"?" ms":"";
    return n.toLocaleString(en?"en-US":"zh-CN")+suffix;
  };
  const need=quantity(detail.required), cap=quantity(detail.limit);
  const lower=detail.partial?(en?"at least ":"至少 "):"";
  const exact=need===cap&&detail.unit==="bytes";
  const first=exact?detail.required+" B":need, second=exact?detail.limit+" B":cap;
  return name+" · "+(en?(detail.stage==="deadline"?"elapsed ":"requires ")+lower+first+", limit "+second+". ":
    (detail.stage==="deadline"?"已用":"需要")+lower+first+"，上限 "+second+"。")+tip;
}
