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
      bankProgress:{completed:rootStatus==="idle"?0:3,total:rootStatus==="idle"?0:12},readiness:{equity:"deferred",ev:"deferred","action-ev":"deferred"},error:null});
  });
  await page.goto("/solver/real?new=1&offlineStudy="+study+"&offlineProfile=solutions");
  // The actual product may omit the global language selector in archive mode;
  // choose product locale before reopening the archive entry if it exists.
  const language=page.locator(".product-language-select");
  if(await language.count())await language.selectOption(locale);
  const workbench=page.locator(".hu-research-workbench");
  await expect(workbench).toHaveAttribute("data-policy-eq","loading");
  await expect(workbench).toHaveAttribute("data-policy-ev","deferred");
  await expect(page.locator("[data-root-policy-status]")).toHaveAttribute("data-root-policy-status","running");
  const b=await page.locator(".hu-compact-identity").boundingBox(), a=await page.locator(".hu-compact-actions").boundingBox();
  expect(b).not.toBeNull();expect(a).not.toBeNull();expect(b!.x+b!.width).toBeLessThanOrEqual(a!.x+1);
  const rootSummary=await page.locator(".policy-root-status summary").boundingBox();
  const chips=await page.locator(".policy-current-status").boundingBox();
  expect(Math.abs((rootSummary!.y+rootSummary!.height/2)-(chips!.y+chips!.height/2))).toBeLessThan(3);
  expect(eqRequests).toBe(1);expect(evRequests).toBe(0);
  const readings=page.locator(".rl-node-readings");
  if(await readings.isVisible())await expect(readings).toContainText("—");
  await page.screenshot({path:testInfo.outputPath(`policy-pending-${locale}-${width}.png`)});
  eq.release();
  await expect(workbench).toHaveAttribute("data-policy-eq","ready");
  await expect(workbench).toHaveAttribute("data-policy-ev","loading");
  await expect.poll(()=>evRequests).toBe(1);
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
  const root=page.locator(".policy-root-status summary");await root.click();
  await page.getByRole("button",{name:en?"Pause":"暂停",exact:true}).click();
  await expect(page.locator("[data-root-policy-status]")).toHaveAttribute("data-root-policy-status","paused");
  await page.getByRole("button",{name:en?"Resume":"继续",exact:true}).click();
  await expect(page.locator("[data-root-policy-status]")).toHaveAttribute("data-root-policy-status","running");
  await page.getByRole("button",{name:en?"Cancel":"取消",exact:true}).click();
  await expect(page.locator("[data-root-policy-status]")).toHaveAttribute("data-root-policy-status","cancelled");
  await page.reload();
  await expect(page.locator("[data-root-policy-status]")).toHaveAttribute("data-root-policy-status","cancelled");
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
