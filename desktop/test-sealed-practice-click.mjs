// Disposable guest-only interaction with the actual /play renderer (no mock or dev server).
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
const [base,handId,out]=process.argv.slice(2);
if(process.env.USERNAME!=='WDAGUtilityAccount' || !/^http:\/\/127\.0\.0\.1:\d+$/.test(base) || !/^[\w-]+$/.test(handId)) throw Error('guest fixtures only');
const edge=[process.env['ProgramFiles(x86)'],process.env.ProgramFiles].filter(Boolean).map(d=>join(d,'Microsoft/Edge/Application/msedge.exe')).find(existsSync);
if(!edge) throw Error('Edge is not installed in this guest');
const profile=mkdtempSync(join(tmpdir(),'sealed-practice-browser-'));
const proc=spawn(edge,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'});
const until=Date.now()+45000;
let ws;
async function wait(fn,description){while(Date.now()<until){const result=await fn(); if(result)return result;await sleep(150);}throw Error('Timed out: '+description);}
try {
 const port=await wait(()=>{try{return +readFileSync(join(profile,'DevToolsActivePort'),'utf8').split('\n')[0]}catch{return 0}},'Edge readiness');
 const tab=await wait(async()=>(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.type==='page' && t.url==='about:blank'),'browser page (not an extension)');
 ws=new WebSocket(tab.webSocketDebuggerUrl);await new Promise((yes,no)=>{ws.onopen=yes;ws.onerror=no;});
 let uid=0;const pending=new Map();
 ws.onmessage=e=>{const m=JSON.parse(e.data);if(!m.id)return;const p=pending.get(m.id);if(!p)return;pending.delete(m.id);m.error?p.no(Error(m.error.message)):p.yes(m.result)};
 const send=(method,params={})=>new Promise((yes,no)=>{const id=++uid;pending.set(id,{yes,no});ws.send(JSON.stringify({id,method,params}));});
 const runtime=async expression=>(await send('Runtime.evaluate',{expression,returnByValue:true})).result.value;
 await send('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false});
 await send('Page.navigate',{url:base+'/play?hand='+encodeURIComponent(handId)});
 const snap=async name=>writeFileSync(join(out,name+'.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
 const bt=await wait(()=>runtime("(()=>{const b=[...document.querySelectorAll('button')].find(x=>/^(Fold|弃牌)$/i.test(x.innerText.trim())&&!x.disabled&&x.offsetWidth); if(!b)return null; b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,label:b.innerText};})()"),'visible legal Fold button').catch(async error=>{await snap('practice-missing-action');const names=await runtime("JSON.stringify([...document.querySelectorAll('button')].map(b=>b.innerText.slice(0,60)).slice(0,60))");throw Error(error.message+'; visible controls: '+names)});
 await snap('practice-before-action');
 await send('Input.dispatchMouseEvent',{type:'mousePressed',x:bt.x,y:bt.y,button:'left',clickCount:1});
 await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:bt.x,y:bt.y,button:'left',clickCount:1});
 console.log('Click on rendered Practice action: '+bt.label);
 await wait(async()=>{const meta=await(await fetch(base+'/api/analysis/session')).json();const r=await(await fetch(base+'/api/analysis/call',{method:'POST',headers:{'X-Riverline-Session':meta.token,'Content-Type':'application/json'},body:JSON.stringify({tool:'game_get',input:{workspaceId:meta.workspaceId,handId}})})).json();return r.ok&&r.data.id===handId&&r.data.complete;},'server-confirmed settlement');
 await sleep(500);await snap('practice-after-action');console.log('Deferred server readback confirms this same hand settled.');
 await Promise.race([send('Browser.close').catch(()=>{}),sleep(1200)]);
} catch (error) {
 writeFileSync(join(out,'practice-click-error.txt'),String(error.message).slice(0,4096));
 throw error;
} finally {ws?.close();proc.kill();}
