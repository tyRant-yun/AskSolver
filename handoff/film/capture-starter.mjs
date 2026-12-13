import {fork} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'file:///E:/poker/poker_coach/node_modules/playwright/index.mjs';
const root=path.resolve('.work/desktop');
const child=fork(path.join(root,'server.mjs'),['--independent-product-config',path.resolve('.work/launch.json')],{cwd:root,silent:false,env:{...process.env,RIVERLINE_PORT:'0',RIVERLINE_SOLVER_LIBRARY_DIR:path.resolve('.work/desktop/solutions')}});
let browser;
const scale=Number(process.env.DPR||1);
const trace=[];
try{
const [{port}]=await once(child,'message',{signal:AbortSignal.timeout(10000)});
const base='http://127.0.0.1:'+port;
browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const page=await browser.newPage({viewport:{width:1440,height:930},deviceScaleFactor:scale,locale:'zh-CN'});
page.setDefaultTimeout(7000);
const build=await (await page.request.get(base+'/build.json')).json();
assert.equal(build.productCommit,'c294b2b38b0edd2fbb0f6ee6a6752762b8b18123');
assert.equal(build.uiTree,'447976442f5f9be79a69061b8d5ccadd68e1a20f');
assert.equal(build.dirty,false);
const log={build,base,chrome:browser.version(),scale,trace,reference:JSON.parse(fs.readFileSync('.work/desktop/starter/reference-hu-v1.json'))};
const snap=async(name)=>{
  await page.waitForTimeout(600);
  await page.evaluate(()=>document.fonts.ready);
  await page.waitForTimeout(380);
  const file=(scale>1?'public/':'.work/')+name+'.png';
  await page.screenshot({path:file});
  trace.push({file,url:page.url()});
  fs.writeFileSync('.work/'+name+'.txt',await page.locator('body').innerText());
  fs.writeFileSync('.work/'+name+'.json',JSON.stringify(await page.locator('button,a,[role="button"],[role="tab"]').evaluateAll(es=>es.map(e=>{const {x,y,width:w,height:h}=e.getBoundingClientRect();return [e.innerText?.slice(0,48),e.getAttribute('aria-label'),e.title,x,y,w,h]}).filter(a=>a[5]>0))));
  fs.writeFileSync((scale>1?'out/':'.work/')+'starter.json',JSON.stringify(log,null,2));
};
const click=async locator=>{
 const box=await locator.boundingBox();
 trace.push({clicked:await locator.innerText(),label:await locator.getAttribute('aria-label'),box});
 await locator.click();
 await page.mouse.move(1433,925);
};
const button=name=>page.getByRole('button',{name,exact:true});
await page.goto(base+'/play');await page.waitForTimeout(600);trace.push({url:page.url(),title:await page.title(),body:(await page.locator('body').innerText()).slice(0,64)});
await page.goto(base+'/solver/real');
await snap('start');
await click(button('打开研究'));
await page.getByRole('link',{name:/入门解库 · 翻牌到河牌/}).waitFor();
await snap('library');
await click(page.getByRole('link',{name:/入门解库 · 翻牌到河牌/}));
await page.waitForURL(/reference=hu-v1/);
await page.locator('.hu-research-workbench').waitFor();
const settle=async()=>{await page.getByText(/正在读取当前固定解节点/).waitFor({state:'hidden',timeout:25000});};
await settle();
await page.getByText('91.2%',{exact:true}).first().waitFor();
await snap('flop');
const next=async (l,name)=>{await click(l);await page.waitForTimeout(430);await settle();await snap(name)};
await next(button('下注至 1 bb · 50%底池'),'bet');
await next(page.getByRole('button',{name:/^跟注/}).first(),'call');
await click(button('选择公共牌 Ks').first());
await page.getByText('62.9%',{exact:true}).first().waitFor({timeout:20000});
await snap('turn');
const mode=page.locator('select:has(option[value="weight"])').first();
for(const [label,name] of [['范围占比','range'],['权益','equity'],['EV','ev']]){
  await mode.selectOption({label});
  trace.push({selected:label});await settle();await snap(name);
}
} finally {await browser?.close();child.kill('SIGTERM')}
