import { useEffect, useRef } from "react";
import { useProductLocale } from "../../src/i18n/product-locale";

const features = {
 river: ["继续研究河牌","Explore the river","网页到转牌结束。下载桌面版，按本例参数建立范围和行动树，求解后即可选择河牌并查看双方策略。","The preview stops at the turn. Recreate the ranges and tree on desktop, solve, then deal a river to inspect both strategies."],
 solve:["新建求解","New solve","编辑双方范围、下注尺度和有效后手，在本机计算自己的策略。","Edit both ranges, sizes and effective stacks, then solve locally."],
 lock:["Node Lock","Node Lock","在桌面版锁定对手组合的行动频率，另存实验并比较 EV。","Lock action frequencies by combo and compare EV in a separate desktop study."],
 coach:["AI 教练","AI coach","在桌面版连接自己的模型，围绕当前组合和行动线连续追问。模型服务可能另行收费。","Connect a model on desktop and ask follow-up questions about a combo and its line. Provider charges may apply."],
 ev:["EV 构成","EV breakdown","线上可查 EV 和各行动的收益。要把收益拆成弃牌、对手弃牌和摊牌贡献，请在桌面版求解。","The web study shows EV and action values. Solve on desktop for contributions from folds, opponent folds and showdowns."],
 branch:["展开完整行动树","Explore more branches","这条分支未打包。桌面版可以自定义行动树并计算其他分支。","This continuation is outside the web study. Build and solve other branches on desktop."],
 end:["本手结束","End of hand","弃牌或全下跟注后没有下一次决策。可返回此前的行动，或在桌面版调整范围重新求解。","There is no further decision after a fold or an all-in call. Revisit an earlier action or change the ranges on desktop."]
} as const;
export type Feature=keyof typeof features;
export function Desktop({feature,close}:{feature?:Feature;close:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 const en=useProductLocale().locale==="en";
 const t=(a:string,b:string)=>en?b:a;
 const route=document.documentElement.dataset;
 useEffect(()=>{if(feature)ref.current?.showModal()},[feature]);
 if(!feature)return null;
 const copy=features[feature];
 return <dialog ref={ref} aria-labelledby="desktop-heading" className="demo-prompt" onClose={close}
 onClick={e=>{if(e.target===e.currentTarget)ref.current?.close()}}>
 <div><small>AskSolver　/　Windows x64</small>
 <h2 id="desktop-heading">{copy[en?1:0]}</h2><p>{copy[en?3:2]}</p>
 <a href="../quick-start/" target="_top">{t("查看牌局参数与操作步骤","See setup and instructions")} ↗</a>
 <footer><button className="demo-plain" onClick={()=>ref.current?.close()}>{t("继续浏览","Keep exploring")}</button>
 <a className="demo-download" href={route.download||"https://github.com/tyRant-yun/AskSolver/releases/latest"} target="_top">{route.withdrawn==="true"?t("安装状态","Status"):t("下载桌面版","Download desktop")}</a></footer></div>
 </dialog>
}
