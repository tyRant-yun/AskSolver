import { calculateShowdownEquity } from "../../runtime/analysis/offline-showdown-equity.cjs";
import { writeFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { test,expect,type Route } from "@playwright/test";
const archive="a".repeat(64),study="study-"+archive,evalHash="b".repeat(64),jobId="c".repeat(32);
const board=["2c","7d","9h"];
const units={amount:"cbb",ev:"display-bb",quality:"centred-bb",frequency:"fraction",equity:"fraction"};
const menu=[{index:0,action:"Check",kind:"Check",card:null,sizeCbb:-1,frequency:.75},{index:1,action:"Bet(300)",kind:"Bet",card:null,sizeCbb:300,frequency:.25}];
const actions=["check","bet-to:300"];
function view(path:number[],seat:number,mode:"strategy"|"equity"|"values"){
 const child=path.length>0,actor=child?1:0,eq=mode!=="strategy",ev=mode==="values";
 const combos=seat===0?[["AsAh","AA"],["KsQs","KQs"],["7s7h","77"]]:[["AcAd","AA"],["KhQh","KQs"],["7c7h","77"]];
 const rows=combos.map(([combo,hand],i)=>({combo,hand,ownReachWeight:.8,compatibleMass:.4,conditionalProbability:1/3,
  allocation:seat===actor?[.5+i*.1,.5-i*.1]:null,availability:seat===actor?"available":"not-actor",
  equity:eq?(child?.65:.6):null,evBb:ev?(child?2:0):null,actionEvBb:ev&&seat===actor?(child?[2,2]:[0,0]):null}));
 return {sourceKind:"offline-turn-policy/1",key:study,identity:archive,nonterminalEv:"ARCHIVED",fixedOopFirstCheck:false,usedNoSolver:true,kind:"decision",actor,player:seat,publicBoard:board,potBb:6,stacksBb:[97,97],investedBb:[0,0],path,defaultPath:[],turnPath:null,
  actionHistory:{actionProduct:child?.75:1,fullProduct:child?.75:1},
  steps:child?[{actor:0,action:"Check",sizeCbb:-1,card:null,conditionalProbability:.75,forced:false,decision:{actor:0,actions:menu.map(x=>x.action),potBb:6,investedBb:[0,0]}}]:[],
  menu,rows,blockedRows:[],reachCombos:3,canResolveRiver:false,
  study:{rootPotBb:6,reports:false,compactPosition:true,profile:"fixed-policy-lazy/1",policyEvaluationProtocol:"fixed-policy-hybrid/1",valueStatus:mode==="strategy"?"deferred":mode==="equity"?"equity-ready":"ready",
    ...(mode==="strategy"?{}:{evaluation:{method:mode==="equity"?"fixed-reached-equity-native/1":"fixed-subtree-native/1",archiveSha256:archive,evaluatorSha256:evalHash,cacheHit:false,estimatedBytes:80}}),
    gameId:"d".repeat(64),contextId:"e".repeat(64),scope:"complete-tree",mode:"fixed-policy",analysis:"riverline-policy-evaluation/2",units,provenance:{nodes:6,rounds:20},path,actions,
    absoluteReach:child?.75:1,evBb:ev?(child?[2,0]:[0,0]):[null,null],equity:eq?(child?[.35,.65]:[.6,.4]):[null,null],eqr:[null,null]}};
}
const delay=()=>{let release!:()=>void;const promise=new Promise<void>(r=>release=r);return {promise,release};};
const json=(r:Route,x:unknown)=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify(x)});
const uuid=(i:number)=>`71d602b9-12bb-4ee3-a028-4f17b1466a0${i}`;
for(const [locale,width,height] of [["zh-CN",1366,850],["en",1920,1032],["en",1000,760]] as const){
 test(`policy state independent EQ / EV and durable root UI (${locale} ${width})`,async({page},testInfo)=>{
  const en=locale==="en",errors:string[]=[];page.on("pageerror",e=>errors.push(String(e)));
  await page.setViewportSize({width,height});
  const eq=delay(),ev=delay();let starts=0,rootStatus="idle",eqRequests=0,evRequests=0;const modes:string[]=[];
  await page.route("**/api/analysis/offline-turn?**",async route=>{
    const u=new URL(route.request().url());if(u.searchParams.get("board")!==study)return route.continue();
    const path=(u.searchParams.get("path")??"").split(".").filter(Boolean).map(Number),seat=Number(u.searchParams.get("player")??(path.length?1:0)),
       mode=u.searchParams.get("equity")==="1"?"equity":u.searchParams.get("values")==="1"?"values":"strategy";
    modes.push(mode+":"+path.join("."));
    if(mode==="equity")eqRequests++;
    if(mode==="values")evRequests++;
    if(!path.length&&mode==="equity")await eq.promise;
    if(!path.length&&mode==="values")await ev.promise;
    try{await json(route,view(path,seat,mode));}catch{/* navigation aborted the delayed request */}
  });
  await page.route("**/api/analysis/policy-evaluation",async route=>{
    const request=route.request().postDataJSON();expect(request.studyId).toBe(archive);
    if(request.action==="start-root"){starts++;rootStatus="running";}
    if(request.action==="pause")rootStatus="paused";
    if(request.action==="resume")rootStatus="running";
    if(request.action==="cancel")rootStatus="cancelled";
    return json(route,{status:rootStatus,archiveSha256:archive,physicalPath:[],jobId:rootStatus==="idle"?null:jobId,evaluatorSha256:rootStatus==="idle"?null:evalHash,
      bankProgress:{completed:rootStatus==="idle"?0:rootStatus==="complete"?12:3,total:rootStatus==="idle"?0:12},readiness:rootStatus==="complete"?{equity:"ready",ev:"ready","action-ev":"ready"}:{equity:"deferred",ev:"deferred","action-ev":"deferred"},error:null});
  });
  await page.goto("/solver/real?new=1&offlineStudy="+study+"&offlineProfile=solutions");
  // The actual product may omit the global language selector in archive mode;
  // choose product locale before reopening the archive entry if it exists.
  const language=page.locator(".product-language-select");
  if(await language.count())await language.selectOption(locale);
  const workbench=page.locator(".hu-research-workbench");
  await expect(workbench).toHaveAttribute("data-policy-eq","loading");
  await expect(page.locator("[data-root-policy-status]")).toHaveAttribute("data-root-policy-status","running");
  await expect(workbench).toHaveAttribute("data-policy-ev","loading");
  const b=await page.locator(".hu-compact-identity").boundingBox(), a=await page.locator(".hu-compact-actions").boundingBox();
  expect(b).not.toBeNull();expect(a).not.toBeNull();expect(b!.x+b!.width).toBeLessThanOrEqual(a!.x+1);
  const rootSummary=await page.locator(".policy-root-status summary").boundingBox();
  const chips=await page.locator(".policy-current-status").boundingBox();
  expect(Math.abs((rootSummary!.y+rootSummary!.height/2)-(chips!.y+chips!.height/2))).toBeLessThan(3);
  expect(eqRequests).toBe(1);expect(evRequests).toBe(0);
  const readings=page.locator(".rl-node-readings");
  if(await readings.isVisible())await expect(readings).toContainText("—");
  await page.screenshot({path:testInfo.outputPath(`policy-pending-${locale}-${width}.png`)});
  const anchor=page.locator(".rl-study-return");
  const initial=await anchor.boundingBox();
  await expect.soft(page.locator(".rl-quality-badge")).toBeVisible({timeout:350});
  await expect.soft(page.locator(".rl-source-status")).toBeVisible({timeout:350});
  eq.release();
  await expect(workbench).toHaveAttribute("data-policy-eq","ready");
  await expect(workbench).toHaveAttribute("data-policy-ev","loading");
  // A managed root must not start a foreground EV request while the job runs.
  expect(evRequests).toBe(0);
  if(await readings.isVisible()){await expect(readings).toContainText("60.00%");await expect(readings).toContainText("—");}
  await page.screenshot({path:testInfo.outputPath(`policy-equity-only-${locale}-${width}.png`)});
  const next=page.getByRole("button",{name:en?"Check · follow this line":"过牌 · 走这条线",exact:true});
  await expect(next).toBeEnabled();await next.click();
  await expect(workbench).toHaveAttribute("data-policy-ev","ready");
  await expect(workbench).toHaveAttribute("data-policy-eq","ready");
  expect(starts).toBe(1);expect(modes).toContain("strategy:0");
  ev.release();
  if(await readings.isVisible())await expect(readings).toContainText("2 bb");
  await expect(page.locator("[data-root-policy-status]")).toHaveAttribute("data-root-policy-status","running");
  await page.screenshot({path:testInfo.outputPath(`policy-child-ready-${locale}-${width}.png`)});
  await expect.soft(page.locator(".policy-current-status [data-state=ready]:visible")).toHaveCount(0,{timeout:350});
  await expect.soft(page.getByRole("button",{name:/AI · (节点已绑定|Node connected)/})).toHaveCount(0,{timeout:350});
  await expect(page.locator("#rl-research-assistant")).toHaveAttribute("data-node-bound","true");
  expect(await anchor.boundingBox()).toEqual(initial);
  for(const node of [".rl-source-status",".rl-quality-badge"]){
    expect.soft(await page.locator(node).evaluate(e=>e.clientWidth>0&&e.scrollWidth<=e.clientWidth+1)).toBe(true);
  }
  const root=page.locator(".policy-root-status summary");await root.click();
  await page.getByRole("button",{name:en?"Pause":"暂停",exact:true}).click();
  await expect(page.locator("[data-root-policy-status]")).toHaveAttribute("data-root-policy-status","paused");
  await page.getByRole("button",{name:en?"Resume":"继续",exact:true}).click();
  await expect(page.locator("[data-root-policy-status]")).toHaveAttribute("data-root-policy-status","running");
  await page.getByRole("button",{name:en?"Cancel":"取消",exact:true}).click();
  await expect(page.locator("[data-root-policy-status]")).toHaveAttribute("data-root-policy-status","cancelled");
  await page.reload();
  await expect(page.locator("[data-root-policy-status]")).toHaveAttribute("data-root-policy-status","cancelled");
  expect(modes.filter(x=>x==="values:")).toHaveLength(0);
  rootStatus="complete";
  await page.goto("/solver/real?new=1&offlineStudy="+study+"&offlineProfile=solutions");
  await expect(page.locator("[data-root-policy-status]")).toHaveAttribute("data-root-policy-status","complete");
  await expect(workbench).toHaveAttribute("data-policy-ev","ready");
  expect(modes.filter(x=>x==="values:")).toHaveLength(1);
  await expect(page.locator(".policy-root-status summary")).toBeHidden({timeout:500});
  await page.getByRole("button",{name:en?"Archive details":"档案详情",exact:true}).click();
  await expect(page.getByRole("dialog").locator(".policy-root-metrics")).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText("12/12");
  expect(starts).toBe(1);expect(errors).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 });
}
test("explicit frozen-source and interrupted-publication recovery in real library",async({page},testInfo)=>{
 const recorded:Record<string,unknown>[]=[];let cpuRestored=false,gpuRestored=false,pubRestored=false;
 const intent={profile:"policy-lossless-1",audit:"writer-and-index",qualityAudit:false};
 const cpu={id:uuid(1),name:"Public synthetic CPU",mode:"compact",targetIntent:intent,frozenSourceSha256:archive,cleanupPending:false};
 const cleanup={...cpu,id:uuid(2),name:"Registered source",cleanupPending:true};
 const pub={id:uuid(3),manifestSha256:archive,board,source:"Node Lock",profile:"fixed-policy-lazy/1",blocked:false};
 await page.route("**/api/analysis/session",async route=>{
   const response=await route.fetch();return route.fulfill({response,json:{...(await response.json()),residentFlop:true}});
 });
 await page.route("**/api/compact",async route=>{
   const req=route.request().postDataJSON();recorded.push(req);
   if(req.action==="list")return json(route,{revision:"fixture",entries:[],home:"synthetic",cap:1e9,threads:4});
   if(req.action==="frozen-sources")return json(route,cpuRestored?[cleanup]:[cpu,cleanup]);
   if(req.action==="publication-recovery")return json(route,pubRestored?null:pub);
   if(req.action==="resume-frozen"){expect(req.id).toBe(cpu.id);return json(route,{id:uuid(4),stage:"publishing"});}
   if(req.action==="status"){if(req.id===uuid(4)){cpuRestored=true;return json(route,{id:uuid(4),stage:"saved",key:archive});}return json(route,{stage:"idle"});}
   if(req.action==="recover-publication"){expect(req.id).toBe(pub.id);expect(req.manifestSha256).toBe(pub.manifestSha256);pubRestored=true;return json(route,{study:archive});}
   return route.continue();
 });
 await page.route("**/api/analysis/resident-flop",async route=>{
   const req=route.request().postDataJSON();recorded.push(req);
   if(req.op==="catalog")return json(route,[]);
   if(req.op==="native-recoveries")return json(route,gpuRestored?[]:[{id:uuid(5),profile:"policy-lossless-1",nodes:100,kind:"native-source"},{id:uuid(6),profile:"s3-valued-full/1",nodes:99,kind:"written-candidate"}]);
   if(req.op==="native-recover"){expect(req.id).toBe(uuid(5));gpuRestored=true;return json(route,{study:archive});}
   return route.continue();
 });
 await page.goto("/solver/real?new=1");
 await page.getByRole("button",{name:/打开研究|Open study/}).first().click();
 const shelf=page.locator(".study-recovery-shelf");await expect(shelf).toBeVisible();
 await expect(shelf.locator("[data-recovery-kind]")).toHaveCount(5);
 await expect(shelf.locator("[data-recovery-kind=cpu]").nth(1).getByRole("button")).toHaveCount(0);
 await expect(shelf.locator("[data-recovery-kind=gpu]").nth(1).getByRole("button")).toHaveCount(0);
 expect(recorded.filter(x=>x.action==="resume-frozen"||x.action==="recover-publication"||x.op==="native-recover")).toHaveLength(0);
 await page.screenshot({path:testInfo.outputPath("policy-recovery-shelf.png")});
 await shelf.locator("[data-recovery-kind=cpu]").first().getByRole("button").click();
 await expect.poll(()=>cpuRestored).toBe(true);
 await expect(shelf.locator("[data-recovery-kind=cpu]")).toHaveCount(1);
 await shelf.locator("[data-recovery-kind=gpu]").first().getByRole("button").click();
 await expect.poll(()=>gpuRestored).toBe(true);
 await shelf.locator("[data-recovery-kind=publication]").getByRole("button").click();
 await expect.poll(()=>pubRestored).toBe(true);
 expect(recorded.filter(x=>x.action==="resume-frozen"||x.action==="recover-publication"||x.op==="native-recover")).toHaveLength(3);
});

// Synthetic, disjoint from user studies. Enumerate each seat independently.
// AhKs has positive own reach but is blocked by every OOP holding.
const flop = ["Qh", "Jh", "9d"];
const holdings = [
  [["AhAd", "AA"], ["KsQs", "KQs"]],
  [["AcKd", "AKo"], ["8h7d", "87o"], ["AhTs", "ATo"], ["AhKs", "AKo"]],
];
const cardId = (card: string) => "23456789TJQKA".indexOf(card[0])*4 + "cdhs".indexOf(card[1]);
function bilateralView(child: boolean, seat: number, equity: boolean) {
  const path = child ? [0] : [], actor = child ? 1 : 0;
  const source = view(path, seat, equity ? "equity" : "strategy");
  const weights = [child ? [.6, .15] : [1, .5], [.5, .5, .25, .125]];
  const pairs = holdings.map((side, s) => side.map(([combo], i) => [
    ...[cardId(combo.slice(0,2)),cardId(combo.slice(2))].sort((a,b)=>a-b),weights[s][i],
  ]));
  const sides = pairs.map((hero,s) => {
    const opponent = pairs[1-s];
    const mass = hero.map(([a,b,w]) => w * opponent.reduce((n,[x,y,v]) =>
      n + (a===x||a===y||b===x||b===y ? 0 : v),0));
    const total = mass.reduce((n,x)=>n+x,0);
    const eq = calculateShowdownEquity({ board: flop.map(cardId), hero, opponent }).values;
    return { mass, total, eq, mean: mass.reduce((n,x,i)=>n+x*(eq[i]??0),0)/total };
  });
  const side = sides[seat];
  const rows = holdings[seat].map(([combo,hand],i) => ({
    combo, hand, ownReachWeight:weights[seat][i], compatibleMass:side.mass[i],
    conditionalProbability:side.mass[i]/side.total, equity:equity ? side.eq[i] : null,
    allocation:seat===actor ? (!child && i===1 ? [.3,.5,.2] : [.6,.2,.2]) : null,
    availability:side.mass[i]===0 ? "unreachable" : seat===actor ? "available" : "not-actor",
    evBb:null, actionEvBb:null,
  }));
  const check = .7875 / 1.625;
  const menu = [
    {index:0,action:"Check",kind:"Check",sizeCbb:-1,card:null,frequency:child ? .6 : check},
    {index:1,action:"Bet(660)",kind:"Bet",sizeCbb:660,card:null,frequency:child ? .2 : .8-check},
    {index:2,action:"Bet(1500)",kind:"Bet",sizeCbb:1500,card:null,frequency:.2},
  ];
  return { ...source, rows, menu, publicBoard:flop, potBb:20, stacksBb:[90,90],
    quality:{state:"unmet",targetPct:.1,actualPct:.4,basis:"physical",stop:"rounds"},
    steps:source.steps.map(step=>({...step,conditionalProbability:check,decision:{...step.decision,potBb:20,actions:menu.map(m=>m.action)}})),
    actionHistory:{actionProduct:child?check:1,fullProduct:child?check:1},
    reachCombos:weights.map(values=>values.reduce((sum,v)=>sum+v,0)),
    study:{...source.study,actions:["check","bet-to:660","bet-to:1500"],rootPotBb:20,
      absoluteReach:child?check:1,equity:sides.map(s=>equity?s.mean:null)},
  };
}

async function openBilateral(page: Page, locale: "zh-CN"|"en", intercept?: (route:Route,n:number)=>Promise<void>, evGate?: Promise<void>) {
  const calls:string[] = [];
  await page.setViewportSize({width:locale==="en"?1100:1520,height:940});
  await page.route("**/api/analysis/policy-evaluation", async route=>{
    expect(route.request().postDataJSON().action).toBe("status");
    // Only a completed root bank allows foreground projection. The other
    // cases must show the bank limit without scheduling another root EV.
    if(evGate) return json(route,{status:"complete",archiveSha256:archive,physicalPath:[],jobId,evaluatorSha256:evalHash,
      bankProgress:{completed:49,total:49},readiness:{equity:"ready",ev:"ready","action-ev":"ready"},error:null});
    await json(route,{status:"resource-limit",archiveSha256:archive,physicalPath:[],jobId,evaluatorSha256:evalHash,
      bankProgress:{completed:0,total:49},readiness:{equity:"deferred",ev:"deferred","action-ev":"deferred"},error:"POLICY_VALUE_RESOURCE_LIMIT"});
  });
  await page.route("**/api/analysis/offline-turn?**", async route=>{
    const q = new URL(route.request().url()).searchParams;
    if(q.get("board")!==study) return route.continue();
    const path=q.get("path")??"", child=path==="0", seat=Number(q.get("player")??(child?1:0));
    const lane=q.has("equity")?"eq":q.has("values")?"ev":"strategy";
    const name=[path||"root",seat,lane].join("/");
    calls.push(name);
    if(lane==="ev"){
      if(!evGate)return route.fulfill({status:429,json:{code:"POLICY_VALUE_RESOURCE_LIMIT"}});
      await evGate;
      // A delayed synthetic value reply supplies EV but no independent EQ.
      const payload=bilateralView(child,seat,false), values=view([],seat,"values");
      return json(route,{...payload,study:{...payload.study,valueStatus:"ready",evaluation:values.study.evaluation,evBb:values.study.evBb},
        rows:payload.rows.map(row=>({...row,evBb:row.compatibleMass>0?0:null,actionEvBb:seat===payload.actor&&row.compatibleMass>0?[0,0,0]:null})).reverse()});
    }
    if(intercept&&name==="root/1/eq")return intercept(route,calls.filter(call=>call===name).length);
    await json(route,bilateralView(child,seat,lane==="eq"));
  });
  await page.goto("/solver/real?new=1&offlineStudy="+study+"&offlineProfile=solutions");
  const language=page.locator(".product-language-select");
  if(await language.count())await language.selectOption(locale);
  await expect(page.locator("[data-current-value=ev]")).toHaveAttribute("data-state",evGate?"loading":"error");
  await expect(page.locator("[data-current-value=eq]")).toHaveAttribute("data-state","ready");
  expect(calls.filter(c=>c.endsWith("/eq"))).toEqual(["root/0/eq"]);
  await page.locator('[data-hu-view="ranges"]').click();
  await expect(page.locator(".study-chart-readouts [data-side='0'] [data-surface='percentile-hand']")).toBeVisible();
  return calls;
}

test("策略档详情按需读取双席 EQ 且 EV 资源受限不遮蔽曲线", async({page},info)=>{
  const calls=await openBilateral(page,"zh-CN");
  const readings=page.locator(".rl-node-readings");
  const row=page.locator(".study-chart-readouts [data-surface=percentile-hand]");
  await expect.soft(row).toHaveCount(2,{timeout:3000});
  await page.screenshot({path:info.outputPath("distribution-zh.png")});
  await writeFile(info.outputPath("equity-requests.json"),JSON.stringify({calls,summary:await readings.innerText(),
    rows:await row.allTextContents(),root:await page.locator(".policy-root-status summary").innerText()},null,2));
  await expect(page.locator(".rl-quality-badge")).toHaveAttribute("data-quality","unmet");
  await expect(readings).toContainText("—");
  await expect(page.locator(".policy-root-status summary")).toContainText("资源受限");
  await expect(page.locator("[data-current-value=ev]")).toHaveAttribute("title",/资源受限/);
  await page.locator(".policy-root-status summary").click();
  await expect(page.locator(".policy-root-menu")).toContainText("0/49");
  await expect(page.locator(".policy-root-menu")).toContainText("前沿");
  await page.screenshot({path:info.outputPath("root-progress-zh.png")});
  await page.locator(".policy-root-status summary").click();
  expect(calls.filter(c=>c.endsWith("/eq"))).toEqual(["root/0/eq","root/1/eq"]);
  expect(calls.filter(c=>c.endsWith("/ev"))).toEqual([]);
  await page.locator('[data-hu-view="strategy"]').click();
  await page.locator('[data-hu-view="ranges"]').click();
  await expect(row).toHaveCount(2);
  expect(calls.filter(c=>c.endsWith("/eq"))).toHaveLength(2);
  expect(calls.filter(c=>c.endsWith("/ev"))).toHaveLength(0);
});

test("策略档双席 EQ 按身份重试并丢弃旧节点响应",async({page},info)=>{
  const late=delay();
  const calls=await openBilateral(page,"en",async(route,n)=>{
    if(n===1) return json(route,bilateralView(false,0,true)); // Wrong seat.
    if(n===2) {
      const partial=bilateralView(false,1,true);
      partial.rows[0].equity=null;
      return json(route,partial);
    }
    if(n===3)return route.fulfill({status:429,json:{code:"BUSY"}});
    await late.promise;
    await json(route,bilateralView(false,1,true));
  });
  const eq=page.locator("[data-current-value=eq]");
  const actor=page.locator(".study-chart-readouts [data-side='0'] [data-surface=percentile-hand]");
  const other=page.locator(".study-chart-readouts [data-side='1']");
  await expect(eq).toHaveAttribute("data-state","error");
  await expect(actor).toBeVisible();
  await expect(other.locator("[data-surface=percentile-hand]")).toHaveCount(0);
  await eq.click();
  await expect(eq).toHaveAttribute("data-state","error");
  await expect(actor).toBeVisible();
  await expect(other.locator("[data-surface=percentile-hand]")).toHaveCount(0);
  await page.screenshot({path:info.outputPath("partial-en.png")});
  await eq.click();
  await expect(eq).toHaveAttribute("title",/busy/i);
  await page.screenshot({path:info.outputPath("retry-en.png")});
  await eq.click();
  await expect(eq).toHaveAttribute("data-state","loading");
  await expect.poll(()=>calls.filter(c=>c==="root/1/eq").length).toBe(4);
  await expect(actor).toBeVisible();
  await expect(other).toContainText(/Reading|Computing/i);
  const cancelled=page.waitForEvent("requestfailed",{timeout:5000,predicate:req=>{
    const q=new URL(req.url()).searchParams;
    return q.get("player")==="1"&&q.has("equity")&&q.get("path")==="";
  }});
  await page.locator('[data-hu-view="strategy"]').click();
  await page.getByRole("button",{name:"Check · follow this line",exact:true}).click();
  const failed=await cancelled;
  late.release();
  await expect(eq).toHaveAttribute("data-state","ready");
  await expect(page.locator("[data-current-value=ev]")).toHaveAttribute("data-state","error");
  await page.locator('[data-hu-view="ranges"]').click();
  await expect(page.locator(".study-chart-readouts [data-surface=percentile-hand]")).toHaveCount(2);
  await expect(page.locator(".rl-quality-badge")).toHaveAttribute("data-quality","unmet");
  expect(calls.filter(c=>c.endsWith("/ev"))).toEqual(["0/1/ev"]);
  expect(calls.filter(c=>c.endsWith("/eq"))).toEqual(["root/0/eq",...Array(4).fill("root/1/eq"),"0/1/eq","0/0/eq"]);
  await page.screenshot({path:info.outputPath("child-en.png")});
  await writeFile(info.outputPath("aborted.json"),JSON.stringify({calls,aborted:failed.failure()?.errorText},null,2));
});

test("补读副席 EQ 时保留已启动的 EV 请求",async({page})=>{
  const ev=delay();
  try {
    const calls=await openBilateral(page,"zh-CN",async(route,n)=>{
      if(n===1)return route.fulfill({status:408,json:{code:"POLICY_VALUE_TIMEOUT"}});
      await json(route,bilateralView(false,1,true));
    },ev.promise);
    const eq=page.locator("[data-current-value=eq]");
    await expect(eq).toHaveAttribute("title",/IP EQ.*超时/);
    await expect(eq).toBeEnabled();
    await eq.click();
    await expect(eq).toHaveAttribute("data-state","ready");
    const readouts=page.locator(".study-chart-readouts [data-surface=percentile-hand]");
    await expect(readouts).toHaveCount(2);
    const exact=await readouts.allTextContents();
    await expect(page.locator("[data-current-value=ev]")).toHaveAttribute("data-state","loading");
    expect(calls.filter(c=>c.endsWith("/ev"))).toEqual(["root/0/ev"]);
    ev.release();
    await expect(page.locator("[data-current-value=ev]")).toHaveAttribute("data-state","ready");
    await expect(page.locator(".rl-node-readings")).toContainText("81.19%");
    expect(await readouts.allTextContents()).toEqual(exact);
    expect(calls.filter(c=>c.endsWith("/eq"))).toEqual(["root/0/eq","root/1/eq","root/1/eq"]);
    await expect.poll(()=>calls.filter(c=>c.endsWith("/ev"))).toEqual(["root/0/ev","root/1/ev"]);
  } finally {
    ev.release();
  }
});
test("P0 detail matrix tracks and assistant discovery",async({page},info)=>{
 for(const locale of ["zh-CN","en"] as const){
  await openBilateral(page,locale);
  for(const [width,height] of [[1920,1032],[1366,768],[980,760],[900,820]]){
   await page.setViewportSize({width,height});
   for(const theme of ["coral","porcelain","obsidian"]){
    await page.locator(".product-appearance-toggle").click();
    await page.locator('.appearance-menu [data-theme="'+theme+'"]').click();
    const grid=page.locator(".hu-range-top [data-matrix-role=range]");
    await expect(grid).toHaveCount(2);
    const boxes=await grid.evaluateAll(els=>els.map(el=>{const b=el.getBoundingClientRect(),p=el.closest(".hu-range-top")!,r=p.getBoundingClientRect(),cells=Array.from(el.querySelectorAll("button"));return {width:b.width,parent:r.width,columns:getComputedStyle(p).gridTemplateColumns,minCell:Math.min(...cells.map(c=>c.getBoundingClientRect().width)),overlap:cells.filter(c=>{const label=c.querySelector("span");return label&&label.getBoundingClientRect().width>c.getBoundingClientRect().width+.5}).length}}));
    const prefix=locale+"-"+width+"-"+theme;
    console.log(prefix,JSON.stringify(boxes));
    await page.screenshot({path:info.outputPath(prefix+"-details.png")});
    for(const b of boxes){expect(b.width).toBeGreaterThanOrEqual(width>1120?b.parent-2:b.parent/2-8);expect(b.minCell).toBeGreaterThanOrEqual(21);expect(b.overlap).toBe(0);}
    await page.locator('[data-hu-view="strategy"]').click();
    await page.locator(".hu-main-matrix [data-matrix-role=strategy] button").filter({hasText:"KQs"}).first().click();
    await page.mouse.move(1,1);
    const combos=page.locator(".hu-inspector [data-count='4']");
    await expect(combos).toHaveCount(1);
    await expect(combos.locator("article")).toHaveCount(4);
    {
      const metric=await combos.evaluate(el=>{const b=el.getBoundingClientRect(),s=el.closest(".hu-scroll")!.getBoundingClientRect();return {height:b.height,remaining:s.bottom-b.bottom}});
      console.log(prefix,"combo cards",JSON.stringify(metric));
      if(width===1920)expect(metric.remaining).toBeLessThanOrEqual(72);
    }
    await page.screenshot({path:info.outputPath(prefix+"-strategy.png")});
    const launch=page.locator(".rl-tutor-launch");await expect(launch).toBeVisible();
    {
      const box=await launch.boundingBox();
      expect(box&&box.width===58&&box.height===58).toBeTruthy();
      const anchor=await page.locator("#rl-research-assistant").getAttribute("data-default-anchor");
      expect(["inspector","header"]).toContain(anchor);
      if(width===1920)expect(anchor).toBe("inspector");
      await expect(launch.locator(".rl-coach-launch-label")).toHaveCount(0);
      const blocked=await launch.evaluate(el=>{
        const b=el.getBoundingClientRect(),scope=el.closest("#rl-research-assistant")!;
        return [9,29,49].flatMap(x=>[9,29,49].map(y=>document.elementsFromPoint(b.x+x,b.y+y).filter(n=>!scope.contains(n))[0]?.closest("button,a,input,select,textarea,[role=button],[role=tab]")?.textContent?.trim()??null)).filter(Boolean);
      });
      expect(blocked).toEqual([]);
      {
        await combos.evaluate(el=>{const scroll=el.closest(".hu-scroll")!;scroll.scrollTop=scroll.scrollHeight;});
        const cardBox=await combos.boundingBox(), currentOrb=await launch.boundingBox();
        expect(cardBox&&currentOrb&&(cardBox.y>=currentOrb.y+currentOrb.height || cardBox.y+cardBox.height<=currentOrb.y || cardBox.x>=currentOrb.x+currentOrb.width || cardBox.x+cardBox.width<=currentOrb.x)).toBeTruthy();
      }
    }
    if(locale==="en" && width<=980){
      const tabs=page.locator(".hu-inspector .hu-tabs");
      const block=tabs.getByRole("button",{name:"Blocker effects",exact:true});
      const overflow=await tabs.evaluate(el=>({scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,overflowX:getComputedStyle(el).overflowX}));
      if(overflow.scrollWidth>overflow.clientWidth)expect(["auto","scroll"]).toContain(overflow.overflowX);
      await block.click();
      await expect(block).toHaveAttribute("aria-pressed","true");
      await page.screenshot({path:info.outputPath(prefix+"-blockers.png")});
      const back=tabs.getByRole("button",{name:/^combos$/i});
      await back.click();
      await expect(back).toHaveAttribute("aria-pressed","true");
    }
    await page.locator('[data-hu-view="composition"]').click();
    await page.screenshot({path:info.outputPath(prefix+"-groups.png")});
    await page.locator('[data-hu-view="ranges"]').click();
   }
  }
  if(locale==="zh-CN")await page.unrouteAll({behavior:"wait"});
 }
});

test("assistant keeps its normalized position from result to setup and back", async ({page})=>{
  await openBilateral(page,"en");
  await page.setViewportSize({width:1366,height:768});
  const launcher=page.locator(".rl-tutor-launch");
  await expect(launcher).toBeVisible();
  // Wait for the responsive default position to settle before the pointer gesture.
  await page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  const url=page.url(), initial=(await launcher.boundingBox())!;
  expect(initial.width).toBe(58);
  expect(initial.y).toBeGreaterThanOrEqual(8);
  const x=initial.x+initial.width/2,y=initial.y+initial.height/2;
  expect(await launcher.evaluate((el,{x,y})=>el.contains(document.elementFromPoint(x,y)),{x,y})).toBe(true);
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x-190,y+140,{steps:10});await page.mouse.up();
  const storage="riverline.assistant.dock.v1";
  const saved=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)!),storage);
  expect(saved.x).toBeLessThan(1);expect(saved.y).toBeLessThan(1);
  await expect(page.locator("#rl-research-assistant")).toHaveAttribute("data-position-mode","custom");
  await page.goto("/solver/real?new=1");
  await expect(launcher).toBeVisible();
  await expect(launcher.locator(".rl-coach-launch-label")).toBeHidden();
  const position=async(w:number,h:number)=>{
    await expect.poll(async()=>{const b=(await launcher.boundingBox())!;return Math.abs(b.x-(8+(1366-16-w)*saved.x))<2&&Math.abs(b.y-(8+(768-16-h)*saved.y))<2&&Math.abs(b.width-w)<1&&Math.abs(b.height-h)<1;}).toBe(true);
  };
  await position(58,58);
  // Navigating does not rewrite a user-chosen anchor.
  expect(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)!),storage)).toEqual(saved);
  await page.goto(url);
  await expect(launcher).toBeVisible();
  await position(58,58);
  await launcher.click();
  await expect(page.locator("#rl-research-assistant")).toHaveAttribute("data-open","true");
  await expect(page.locator("#rl-research-assistant")).toHaveAttribute("data-docked","false");
  await page.getByRole("button",{name:"Collapse assistant",exact:true}).click();
  await position(58,58);
  await launcher.click();
  await page.locator("#rl-research-assistant .rl-tutor-bar strong").dblclick();
  await page.getByRole("button",{name:"Collapse assistant",exact:true}).click();
  await expect(page.locator("#rl-research-assistant")).toHaveAttribute("data-position-mode","default");
  await expect.poll(async()=>Math.round((await launcher.boundingBox())!.y)).toBe(Math.round(initial.y));
  expect(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)!).positionMode,storage)).toBe("default");
  await page.reload();
  await expect(page.locator("#rl-research-assistant")).toHaveAttribute("data-position-mode","default");
  await expect.poll(async()=>Math.round((await launcher.boundingBox())!.y)).toBe(Math.round(initial.y));
});

test("pre-existing assistant coordinates are not reinterpreted as first use", async ({page})=>{
  const storage="riverline.assistant.dock.v1", old={x:.2,y:.7,width:442,height:710,dockWidth:442};
  await page.addInitScript(({storage,old})=>{if(!localStorage.getItem(storage))localStorage.setItem(storage,JSON.stringify(old));},{storage,old});
  await page.setViewportSize({width:1366,height:768});
  await page.goto("/solver/real?new=1");
  const launcher=page.locator(".rl-tutor-launch");
  await expect(launcher).toBeVisible();
  await expect(page.locator("#rl-research-assistant")).toHaveAttribute("data-position-mode","custom");
  const check=async(width:number,height:number)=>await expect.poll(async()=>{const b=(await launcher.boundingBox())!;return Math.abs(b.x-(8+(width-16-58)*old.x))<2&&Math.abs(b.y-(8+(height-16-58)*old.y))<2&&b.width===58&&b.height===58;}).toBe(true);
  await check(1366,768);await page.setViewportSize({width:900,height:820});await check(900,820);
  expect(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)!),storage)).toEqual(old);
});

test("first-use result orb opens beside the matrix and returns to the marked inspector slot",async({page},info)=>{
 await openBilateral(page,"zh-CN");
 await page.setViewportSize({width:1920,height:1032});
 await page.locator('[data-hu-view="strategy"]').click();
 const orb=page.locator(".rl-tutor-launch"),shell=page.locator("#rl-research-assistant");
 await expect(shell).toHaveAttribute("data-default-anchor","inspector");
 await expect(shell).toHaveAttribute("data-position-mode","default");
 const before=(await orb.boundingBox())!;
 expect(before.width).toBe(58);expect(before.height).toBe(58);
 expect(before.x+before.width/2).toBeGreaterThan(1666);
 expect(before.x+before.width/2).toBeLessThan(1850);
 expect(before.y+before.height/2).toBeGreaterThan(336);
 expect(before.y+before.height/2).toBeLessThan(456);
 await orb.click();
 await expect(shell).toHaveAttribute("data-open","true");
 await expect(shell).toHaveAttribute("data-docked","true");
 await expect.poll(async()=>{const m=await page.locator(".hu-main-matrix").boundingBox(),s=await shell.boundingBox();
   return !!m&&!!s&&m.width>0&&m.x+m.width<=s.x+1;
 }).toBe(true);
 const panel=(await shell.boundingBox())!;
 expect(panel.x>=0&&panel.y>=0&&panel.x+panel.width<=1920&&panel.y+panel.height<=1032).toBe(true);
 await page.getByRole("button",{name:"收起研究助手",exact:true}).click();
 await expect(shell).toHaveAttribute("data-default-anchor","inspector");
 await expect.poll(async()=>{const b=(await orb.boundingBox())!;return Math.abs(b.x-before.x)<2&&Math.abs(b.y-before.y)<2;}).toBe(true);
 expect(await page.evaluate(()=>localStorage.getItem("riverline.assistant.dock.v1"))).toBeNull();
 expect(await page.evaluate(()=>localStorage.getItem("riverline.assistant.mode.v1"))).toBeNull();
 await page.screenshot({path:info.outputPath("orb-chosen-default-return.png")});
 await orb.click();
 await page.getByRole("button",{name:"恢复浮动窗口",exact:true}).click();
 await expect(shell).toHaveAttribute("data-docked","false");
 await page.getByRole("button",{name:"收起研究助手",exact:true}).click();
 await orb.click();
 await expect(shell).toHaveAttribute("data-docked","false");
 expect(await page.evaluate(()=>localStorage.getItem("riverline.assistant.mode.v1"))).toBe("floating");
});
