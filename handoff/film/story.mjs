import fs from 'node:fs';
import {chromium} from 'file:///E:/poker/poker_coach/node_modules/playwright/index.mjs';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
const crop=(name,x,y,w,h,width)=>{
 const z=width/w;
 return '<div style="width:'+width+'px;height:'+h*z+'px;position:relative;overflow:hidden;border-radius:9px"><img style="position:absolute;width:'+1440*z+'px;left:'+-x*z+'px;top:'+-y*z+'px" src="../public/'+name+'.png"></div>';
};
const panels=[
 ['00–08','打开一个解',crop('hu/library',786,583,623,177,438),'点「打开研究」，选「我的研究 / 范围」。','打开「GPU · 8♥ 7♦ 2♣ · 三街双尺度」。'],
 ['08–17','读懂策略矩阵',crop('hu/flop',231,90,388,150,425),'三倍加注底池，先看 OOP 的策略。','矩阵的橙色代表下注，绿色代表过牌。底部看各行动的整体频率。'],
 ['17–24','找到范围',crop('hu/before',231,90,388,150,425),'把矩阵上方的「策略」切到「范围占比」。','记住左上角的 AA。翻牌行动前，它占 OOP 范围的 2.1%。'],
 ['24–35.6','沿行动线到转牌',crop('hu/call',434,431,383,109,425),'点 1/3 底池，再点跟注。下一张，选红桃 Q。','两街并排对照。左上角的 AA 在 OOP 范围里从 2.1% 升到 2.4%。'],
 ['35.6–47','在河牌看权益',crop('hu/equity',1088,94,337,110,431),'转牌双方过牌，河牌选梅花 J。','切到「权益」，看 AA 格的 91.2%。右侧显示的是选中组合的权益。'],
 ['47–58','换到有 EV 的解',crop('flop',1088,326,337,116,431),'回到「打开研究」，进入「入门解库」。','选 AA，看右侧「期望值 EV」。这一手 A♦A♣ 的 EV 是 2.80 bb，下方可比较各行动。']
];
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>
@page{size:1600px 1120px;margin:0}*{box-sizing:border-box}body{margin:0;background:#fff9f0;color:#172f43;font:22px/1.48 "Microsoft YaHei","Noto Sans SC",sans-serif;-webkit-print-color-adjust:exact}main{width:1600px;height:1120px;padding:48px 62px;background:radial-gradient(ellipse at 96% 0,#ffdec9,transparent 42%)}header,footer,.head,.brand,.thumb{display:flex;align-items:center}header,footer{justify-content:space-between}header{margin-bottom:32px}.brand{font:800 37px Arial;letter-spacing:-1.8px;gap:8px}.brand img{width:44px}.brand small{border-left:1px solid #e1cdbd;font:20px "Microsoft YaHei";letter-spacing:1px;margin-left:14px;padding-left:22px}h1{font-size:47px;letter-spacing:-1.5px;margin:0}section{display:grid;grid-template-columns:repeat(3,1fr);gap:22px}article{background:white;border:1px solid #e4dcd2;border-radius:22px;padding:19px 21px 16px;height:405px}article.sample{border:2px solid #f76a40;padding:18px 20px 15px}.head{gap:15px;font-weight:700;font-size:27px}b{font:700 19px Arial;color:#c3431e;letter-spacing:.2px}i{font:600 16px "Microsoft YaHei";color:#fff;background:#e45229;padding:3px 9px;border-radius:6px;margin-left:auto}.thumb{justify-content:center;height:173px;margin:13px 0 12px;background:#f1f4f6;border-radius:12px;overflow:hidden}p{font-size:21px;line-height:1.48;margin:0 0 5px}p+p{color:#486072;font-size:20px}footer{font-size:19px;margin-top:26px;color:#475766;line-height:1.65}strong{color:#bc4524}.source{text-align:right;font:18px/1.7 Arial,"Microsoft YaHei";color:#745746}
</style><main><header><div class="brand"><img src="../public/riverline.svg">riverline<small>中文官网演示　/　分镜</small></div><h1>从一张翻牌，读到河牌</h1></header><section>${panels.map(([time,title,img,vo,detail],i)=>`<article class="${i===3?'sample':''}"><div class="head"><b>${time} s</b>${title}${i===3?'<i>小样</i>':''}</div><div class="thumb">${img}</div><p>${vo}</p><p>${detail}</p></article>`).join('')}</section>
<footer><div><strong>读数边界</strong>　第一份解档支持三街范围与策略，权益只在河牌提供，未归档逐手 EV。<br>最后一镜明确切换到官方入门解。两个解档的数值分开解读。</div><div class="source">全片拟 58 秒　·　小样 11.6 秒<br>Riverline　/　main　c294b2b　/　2026.12.13</div></footer></main></html>`;
fs.writeFileSync('out/storyboard.html',html);
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try{
const page=await browser.newPage({viewport:{width:1600,height:1120}});
await page.goto(pathToFileURL(path.resolve('out/storyboard.html')).href);
await page.evaluate(()=>document.fonts.ready);
console.log(await page.locator('article').evaluateAll(a=>a.map(x=>[x.clientHeight,x.scrollHeight])));
await page.pdf({path:'out/Riverline-Storyboard.pdf',printBackground:true,preferCSSPageSize:true});
}finally{await browser.close()}
