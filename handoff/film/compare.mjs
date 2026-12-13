import fs from 'node:fs';
const b64=file=>fs.readFileSync(file).toString('base64');
const voices=['Serena','Uncle_Fu'];
const html=`<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><title>Riverline · 声线对听</title><meta name="viewport" content="width=device-width,initial-scale=1">
<style>*{box-sizing:border-box}body{background:radial-gradient(ellipse at 90% 15%,#ffe7d5,transparent 55%),#fffaf4;color:#142f44;font:17px/1.5 "Microsoft YaHei",sans-serif;margin:0}main{width:min(93vw,1180px,132vh);margin:2.3vh auto}header,nav,section{display:flex;align-items:center;gap:12px;flex-wrap:wrap}header{margin-bottom:2vh}h1{font-size:clamp(18px,2.7vh,30px);letter-spacing:.03em;margin:0}small{color:#755749}header small{margin-left:auto}video{display:block;width:100%;height:100%;position:absolute;inset:0;object-fit:contain}.stage{cursor:pointer;aspect-ratio:16/9;position:relative;overflow:hidden;border-radius:20px;box-shadow:0 16px 52px #703b161c,0 0 0 1px white;background:white}button{cursor:pointer;border:1px solid #e1d7ca;font:inherit;border-radius:12px;background:white;color:#173347;font-weight:600;padding:.52em 1em}button:hover{border-color:#ff713f}button[aria-pressed=true]{background:#19354a;color:white;border-color:#19354a}button#play{color:#fff;background:#d44822;border-color:#d44822}nav{margin:2.4vh 0 1.8vh}section{border-top:1px solid #decfc345;padding-top:1.3vh;font-size:15px}section button{background:transparent}em{flex-grow:1}img{width:34px}kbd{color:#814929}button:focus-visible{outline:3px solid #d85d38}@media(max-width:700px){nav,section{font-size:13px;gap:6px}button{padding:.65em .7em}em{display:none}main{width:96vw}header small{display:none}}</style>
<main><header><img src="data:image/svg+xml;base64,${b64('public/riverline.svg')}"><h1>Riverline　/　从翻牌到转牌</h1><small>11.6 秒　·　同稿对听　·　1080p</small></header>
<div class="stage">${voices.map((v,i)=>'<video playsinline preload="auto" style="opacity:'+(1-i)+'" src="data:video/mp4;base64,'+b64('out/Riverline-'+v+'.mp4')+'"></video>').join('')}</div>
<nav><button id="play">播放</button><button id="replay">重播</button><button id="mute" aria-pressed="false">静音</button><em></em><button class="voice" aria-pressed="true">A　Serena</button><button class="voice" aria-pressed="false">B　Uncle Fu</button></nav>
<section><strong>术语单听</strong><small>三倍加注　/　权益　/　EV</small><em></em>${voices.map((v,i)=>'<audio preload="auto" src="data:audio/wav;base64,'+b64('public/vo/'+v+'-terms.wav')+'"></audio><button class="terms">试听 '+(i?'B':'A')+'</button>').join('')}</section></main>
<script>
const clips=[...document.querySelectorAll('video')],samples=[...document.querySelectorAll('audio')],buttons=[...document.querySelectorAll('.voice')],play=document.querySelector('#play'),mute=document.querySelector('#mute');
let who=0,silent=false;
const stopTerms=()=>samples.forEach(a=>a.pause());
const toggle=()=>{const v=clips[who];stopTerms();if(v.paused){if(v.ended)v.currentTime=0;v.play()}else v.pause()};
play.onclick=toggle;document.querySelector('.stage').onclick=toggle;
document.querySelector('#replay').onclick=()=>{stopTerms();clips[who].currentTime=0;clips[who].play()};
mute.onclick=()=>{silent=!silent;mute.setAttribute('aria-pressed',String(silent));clips.forEach(v=>v.muted=silent)};
clips.forEach((v,i)=>{v.onplay=()=>{if(i===who)play.textContent='暂停'};v.onpause=()=>{if(i===who)play.textContent='播放'};});
buttons.forEach((el,i)=>el.onclick=()=>{stopTerms();if(i===who)return;const a=clips[who],b=clips[i],running=!a.paused,t=a.currentTime; a.pause();who=i;b.currentTime=t>=11.58?0:t;b.style.opacity=1;a.style.opacity=0;buttons.forEach((btn,j)=>btn.setAttribute('aria-pressed',String(i===j))); if(running)b.play()});
document.querySelectorAll('.terms').forEach((el,i)=>el.onclick=()=>{clips[who].pause();stopTerms();samples[i].currentTime=0;samples[i].play()});
document.onkeydown=e=>{if(e.code==='Space'){e.preventDefault();toggle()}if(e.code==='KeyA')buttons[0].click();if(e.code==='KeyB')buttons[1].click()};
</script></html>`;
fs.writeFileSync('out/Riverline-AB.html',html);
