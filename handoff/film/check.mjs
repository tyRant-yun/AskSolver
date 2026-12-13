import {chromium} from 'file:///E:/poker/poker_coach/node_modules/playwright/index.mjs';
import {pathToFileURL} from 'node:url';
import fs from 'node:fs';
import {resolve} from 'node:path';
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try{
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  const tests=[];
  for(const name of ['Serena','Uncle_Fu']){
    const media='out/Riverline-'+name+'.mp4';
    await page.setContent('<video style="width:1280px" preload="auto" src="data:video/mp4;base64,'+fs.readFileSync(media).toString('base64')+'"></video>');await page.waitForFunction(()=>document.querySelector('video').readyState>=2);
    await page.locator('video').waitFor();
    if(!process.argv.includes('--frames')){
      for (const mute of [false,true]){
        const test=await page.evaluate(async muted=>{
          const v=document.querySelector('video');
          v.pause();v.currentTime=0;v.muted=muted;v.playbackRate=1;v.controls=false;
          const start=performance.now();
          await v.play();await new Promise((ok,err)=>{v.onended=ok;v.onerror=err;setTimeout(()=>err(Error('playback timeout')),18000)});
          return {muted,rate:v.playbackRate,wallSeconds:(performance.now()-start)/1000,duration:v.duration,width:v.videoWidth,height:v.videoHeight,ended:v.ended,decoded:v.webkitDecodedFrameCount,dropped:v.webkitDroppedFrameCount};
        },mute);
        console.log(name,test);tests.push({media,...test});
      }
    }
    if(name==='Serena'){
      for(const [from,total] of [[49,8],[88,16],[162,16],[222,20],[0,12]]){
        const data=await page.evaluate(async({from,total})=>{
          const v=document.querySelector('video');v.pause();v.controls=false;
          const c=document.createElement('canvas');c.width=1440;c.height=204*Math.ceil(total/4);
          const g=c.getContext('2d');
          for(let i=0;i<total;i++){
            const frame=from?from+i:[0,25,48,76,111,151,162,181,212,249,297,347][i];
            await new Promise(ok=>{v.onseeked=ok;v.currentTime=(frame+.4)/30});
            const x=i%4*360,y=Math.floor(i/4)*204;g.drawImage(v,x,y,360,203);
            g.fillStyle='#20394c';g.fillRect(x,y+182,33,21);g.fillStyle='white';g.font='14px Arial';g.fillText(frame,x+3,y+197);
          }
          return c.toDataURL('image/jpeg',.93).split(',')[1];
        },{from,total});
        fs.writeFileSync('.work/frames-'+from+'.jpg',Buffer.from(data,'base64'));
      }
    }
  }
  if(tests.length)fs.writeFileSync('out/playback.json',JSON.stringify(tests,null,2));
}finally{await browser.close()}
