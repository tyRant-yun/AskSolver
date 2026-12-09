const assert = require("node:assert/strict");
const fs = require("node:fs"); const path = require("node:path"); const {fork}=require("node:child_process");
const {chromium,expect}=require("@playwright/test");
const root=path.resolve(__dirname,"..");
const output=path.join(root,".artifacts","hu-strategy-group-review");fs.mkdirSync(output,{recursive:true});
const replay=JSON.parse(fs.readFileSync(path.join(root,".artifacts","hu-live","budget-replay.json"),"utf8")).preview;
const data=fs.mkdtempSync(path.join(output,"runtime-"));
for(const f of fs.readdirSync(replay.data)) fs.cpSync(path.join(replay.data,f),path.join(data,f),{recursive:true});
const server=fork(path.join(root,"runtime","server.ts"),["--serve"],{cwd:root,execArgv:["--import","tsx"],env:{...process.env,RIVERLINE_DATA:data,RIVERLINE_PORT:"0",RIVERLINE_SOLVER_THREADS:"1"},stdio:["ignore","pipe","inherit","ipc"],windowsHide:true});
server.stdout.on("data",b=>process.stdout.write(b));
const ready=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error("startup timeout")),15000);server.on("message",m=>{if(m?.ready){clearTimeout(timer);resolve(m.port);}});server.once("exit",n=>{clearTimeout(timer);reject(Error("server exit "+n))});});
(async()=>{let browser;try{
const port=await ready;
browser=await chromium.launch({headless:true,executablePath:process.env.RIVERLINE_CHROMIUM||undefined});
const errors=[];
for(const [width,height] of [[1920,912],[1280,720]]){
const page=await browser.newPage({viewport:{width,height}});page.on("pageerror",e=>errors.push(e.message));
await page.goto("http://127.0.0.1:"+port+replay.href);
const button=(name)=>page.getByRole("button",{name,exact:true}).first();
await expect(button("策略分组")).toBeVisible({timeout:25000});
await button("策略分组").click();
const screen=page.getByRole("region",{name:"策略分组工作区"});const matrix=screen.locator('div[aria-label="真实结果矩阵"]');
await expect(screen).toBeVisible({timeout:20000});await expect(matrix.locator("button")).toHaveCount(169);
const rollup=screen.getByRole("complementary",{name:"当前子集行动频率"});
async function shot(name){await page.mouse.move(1,1);await page.screenshot({path:path.join(output,width+"x"+height+"-"+name+".png"),animations:"disabled"});}
await shot("01-overview");
const status=screen.getByRole("status");
const modes=screen.getByRole("button",{name:/^模式 \d+，占可分组范围/});
await modes.first().click();await expect(status).toContainText("模式 1");
const hit=screen.getByRole("button",{name:/^模式 1 · .*占该类/}).filter({visible:true});
let selected=false; for(const cell of await hit.all()){ if(await cell.isEnabled()){await cell.click();selected=true;break;}}
assert(selected);await expect(status).toContainText("模式 1 ·");await expect(rollup.getByRole("button").first()).toBeVisible();await shot("02-intersection");
const scrolled=await page.evaluate(()=>({x:document.documentElement.scrollWidth-innerWidth,y:document.documentElement.scrollHeight-innerHeight}));assert(scrolled.x<=2&&scrolled.y<=2,JSON.stringify(scrolled));
const values=await rollup.locator("b").allTextContents();assert(Math.abs(values.reduce((a,b)=>a+parseFloat(b),0)-100)<=0.3,values.join(","));
await button("清除分组选择").click();await expect(status).toContainText("全部分组");
const select=screen.getByRole("combobox").first();
await select.selectOption("draw");await expect(screen.getByRole("columnheader",{name:"同花听牌"})).toBeVisible();
await select.selectOption("equity");await expect(screen.getByRole("columnheader",{name:/–.*%/}).first()).toBeVisible();
await select.selectOption("combos");const combo=screen.locator(".hu-group-combos button").first();await combo.click();
await expect(combo).toHaveAttribute("aria-pressed","true");await expect(status).toContainText("1 个有效组合");await shot("03-combo");
await screen.getByRole("button",{name:"手牌筛选",exact:true}).click();
await expect(page.getByRole("button",{name:"筛选",exact:true})).toHaveAttribute("aria-pressed","true");
await button("策略").click();await expect(page.getByRole("region",{name:"策略分组工作区"})).toHaveCount(0);
await page.close();console.log("PASS "+width+"x"+height);
}
assert.deepEqual(errors,[]);
}finally{await browser?.close();server.kill();}})().catch(e=>{console.error(e);process.exitCode=1;});
