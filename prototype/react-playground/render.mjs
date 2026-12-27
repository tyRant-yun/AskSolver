import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const dist=resolve('.artifacts/react-playground-dist');
const output=resolve('.artifacts/react-playground-render');
await mkdir(output,{recursive:true});
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 const path=resolve(dist,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
 if(!path.startsWith(dist+sep)){res.writeHead(403).end();return;}
 try{const body=await readFile(path);res.writeHead(200,{'content-type':types[extname(path)]||'application/octet-stream'}).end(body);}catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,channel:'msedge',args:['--disable-background-networking']});
const errors=[],failed=[],api=[],requests=[],witness=[];
try{
 const page=await browser.newPage({viewport:{width:1920,height:915},locale:'zh-CN'});
 page.on('pageerror',e=>errors.push(e.stack||String(e)));page.on('response',r=>{if(r.status()>=400)failed.push([r.status(),r.url()]);});
 page.on('request',r=>{requests.push(r.url());if(r.url().includes('/api/'))api.push(r.url());});
 await page.route('**/*',r=>r.request().url().startsWith(base)?r.continue():r.abort());
 const waitNode=async(text)=>{await page.locator('.hu-research-workbench').waitFor();await page.getByText(text,{exact:false}).first().waitFor();};
 const clickAction=async(i)=>{await page.locator('.spot-current button').nth(i).click()};
 const pick=async(card)=>{await page.locator('[data-picker-card="'+card+'"]').waitFor();await page.locator('[data-picker-card="'+card+'"]').click();};
 const screenshot=async(name)=>{
  await page.waitForTimeout(160);
  const geometry=await page.evaluate(()=>({innerWidth,scrollWidth:document.documentElement.scrollWidth,bodyHeight:document.body.scrollHeight,workbench:document.querySelector('.hu-research-workbench')?.getBoundingClientRect().toJSON(),matrix:document.querySelector('.hu-main-matrix')?.getBoundingClientRect().toJSON(),rangeMatrix:[...document.querySelectorAll('[data-matrix-role=range]')].map(x=>x.getBoundingClientRect().width),buttons:[...document.querySelectorAll('.spot-current button')].map(b=>({name:b.textContent,disabled:b.disabled}))}));
  assert.equal(geometry.scrollWidth,geometry.innerWidth);if(name.includes("details")){assert.equal(geometry.rangeMatrix.length,2);assert.ok(geometry.rangeMatrix.every(w=>w>=210),"detail matrix width too small");}witness.push([name,geometry]);await page.screenshot({path:resolve(output,name+'.png'),fullPage:true});console.log(name,geometry);
 };
 await page.goto(base+'/?lang=zh-CN');
 await waitNode('OOP EQ 54.73%');assert.equal(await page.locator('[data-matrix-role=strategy] button').count(),169);
 assert.match(await page.locator('.hu-inspector').innerText(),/47.58%/);
 await screenshot('zh-1920-root');
 await page.getByRole('button',{name:'详情',exact:true}).click();await screenshot('zh-1920-details');
 await page.getByRole('button',{name:'策略分组',exact:true}).click();await screenshot('zh-1920-groups');
 await page.getByRole('button',{name:'策略',exact:true}).first().click();
 await clickAction(1);await waitNode('OOP EQ 56.92%');await clickAction(1);
 await page.locator('[data-picker-card="Kc"]').waitFor();assert.equal(await page.locator('[data-picker-card]:enabled').count(),49);
 await screenshot('zh-1920-picker');await pick('Kc');await waitNode('OOP EQ 59.32%');
 await clickAction(1);await page.waitForTimeout(200);await clickAction(1);await page.locator('[data-picker-card="2c"]').waitFor();assert.equal(await page.locator('[data-picker-card]:enabled').count(),1);
 await pick('2c');await waitNode('OOP EQ 48.36%');await screenshot('zh-1920-river');
 await page.getByRole('button',{name:'OOP 对 IP · 河牌锁点'}).click();await waitNode('固定节点');await page.getByText('查看锁定节点',{exact:true}).click();await waitNode('45.43% → 53.53%');
 await page.getByText('已锁定（预计算）',{exact:true}).click();await waitNode('OOP EQ 38.78%');assert.equal(await page.locator('.spot-current button:disabled').count(),2);
 await screenshot('zh-1920-locked');
 await page.getByText('English',{exact:true}).click();await page.setViewportSize({width:1440,height:900});await screenshot('en-1440-locked');
 await page.getByRole('button',{name:'BB vs BTN · Flop 77'}).click();await waitNode('OOP EQ 54.73%');await screenshot('en-1440-root');
 await page.getByRole('button',{name:'Range details',exact:true}).click();await screenshot('en-1440-details');
 await page.getByRole('button',{name:'Strategy',exact:true}).first().click();
 await page.setViewportSize({width:390,height:844});await screenshot('en-390-root');await page.getByText('中文',{exact:true}).click();await screenshot('zh-390-root');
 assert.equal(errors.length,0);assert.equal(failed.length,0);assert.equal(api.length,0);assert.ok(requests.every(x=>x.startsWith(base)));
 await writeFile(resolve(output,'receipt.json'),JSON.stringify({tested:witness,errors,failed,api,requests},null,2));
 console.log('FINAL',{errors,failed,api,requests:requests.length});
}finally{await browser.close();server.close();}
