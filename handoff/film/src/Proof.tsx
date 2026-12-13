import React from 'react';
import {AbsoluteFill, Easing, Img, Sequence, interpolate, staticFile, useCurrentFrame, useVideoConfig, Audio} from 'remotion';
import type {Caption} from '@remotion/captions';
import lines from './cues.json';

type Style=React.CSSProperties;
const pos=(left:number,top:number,width?:number,height?:number):Style=>({position:'absolute',left,top,width,height});
const curve=Easing.bezier(.26,.04,.17,1);
function tween(f:number,a:number,b:number,x=0,y=1){
  return interpolate(f,[a,b],[x,y],{easing:curve,extrapolateLeft:'clamp',extrapolateRight:'clamp'});
}
const coral='#fa633a', ink='#182f40';
const glass:Style={boxShadow:'0 34px 68px -23px #74351c38,0 9px 17px -10px #80432136,0 0 0 2px #fff,0 0 0 10px #ffffff98,0 0 0 11px #ffffff',borderRadius:26,overflow:'hidden'};
const font='"Microsoft YaHei","Noto Sans SC",sans-serif';

function Surface(){
  const f=useCurrentFrame();
  const drift=Math.sin(f/89)*54;
  return <AbsoluteFill style={{background:'radial-gradient(ellipse at 100% 41%, #ffd6b6 0%, transparent 47%),radial-gradient(ellipse at -2% 77%,#ffccb1 0%,transparent 40%),linear-gradient(125deg,#fffcf7,#fff7ec 72%,#fffbf4)'}}>
    <svg width={1920} height={1080} viewBox="0 0 1920 1080">
      <defs><linearGradient id="light" x1="0" y1="0" x2="1" y2="0"><stop stopColor="#ff632a"/><stop offset=".32" stopColor="#fff"/><stop offset=".7" stopColor="#ffb485"/><stop offset="1" stopColor="#fc6436"/></linearGradient></defs>
      <g fill="none" stroke="url(#light)">
      {Array.from({length:43},(_,i)=><path key={i} opacity={.13+.44*(i/43)**2} strokeWidth={1.7}
       d={`M-80 ${775+i*6+drift} C${240+drift} ${840-i*10}, 411 ${240+i*12}, 879 ${465+i*6} S 1620 ${1020-i*11}, 2010 ${56+i*9-drift}`}/>)}
      </g>
    </svg>
  </AbsoluteFill>;
}

function Mast(){
 const f=useCurrentFrame();
 return <div style={{...pos(94,40,1732,57),display:'flex',alignItems:'center',color:ink}}>
   <Img src={staticFile('riverline.svg')} style={{width:51,height:51}}/>
   <span style={{fontFamily:'Arial',fontSize:47,fontWeight:800,letterSpacing:-2.7,marginLeft:10}}>riverline</span>
   <div style={{marginLeft:'auto',fontSize:28,fontWeight:600,display:'flex',alignItems:'center',gap:21}}>
    <span style={{color:'#785846',fontSize:26,fontWeight:500}}>三倍加注底池</span>
    <span style={{height:24,width:2,background:'#e8bc9d'}}/>
    {f<91?'翻牌行动':f<167?'选择转牌':'OOP 范围占比'}
   </div>
 </div>
}

// All boxes are in the original product's CSS pixel coordinates at DPR 3.
function Crop({src,x,y,w,h,z,style}:{src:string;x:number;y:number;w:number;h:number;z:number;style?:Style}){
 return <div style={{...pos(0,0,w*z,h*z),overflow:'hidden',...style}}>
   <Img src={staticFile('hu/'+src+'.png')} style={{...pos(-x*z,-y*z,1440*z,930*z),maxWidth:'none'}}/>
 </div>
}
function Cursor({x,y,press,fade=1}:{x:number;y:number;press:number;fade?:number}){
 const f=useCurrentFrame(), t=f-press;
 const k=1-.19*Math.exp(-t*t/4);
 return <div style={{...pos(x,y),opacity:fade,pointerEvents:'none'}}>
  <div style={{...pos(-53,-53,106,106),borderRadius:'100%',boxSizing:'border-box',border:'5px solid '+coral,opacity:t<0?0:tween(t,0,10,.95,0),scale:tween(t,0,10,.2,1.24)}}/>
  <svg width={48} height={59} viewBox="0 0 48 59" style={{...pos(-5,-5),filter:'drop-shadow(0 3px 4px #112b4044)',scale:k,transformOrigin:'5px 5px'}}>
   <path d="M5 4 L8 46 L18 35 L27 54 L36 49 L26 31 L42 30 Z" stroke="white" strokeWidth={4} fill="#17293a" strokeLinejoin="round"/>
  </svg>
 </div>
}
function Lift({src,x,y,w,h,z,left,top,amount,boost=.115}:{src:string;x:number;y:number;w:number;h:number;z:number;left:number;top:number;amount:number;boost?:number}){
 const zoom=1+amount*boost;
 return <div style={{...pos(left,top,w*z,h*z),scale:zoom,opacity:Math.min(amount*6,1),borderRadius:13,boxShadow:`0 15px 30px rgba(33,40,45,${.19*amount}),0 0 0 4px ${coral},0 0 0 8px #fff9`}}>
 <Crop {...{src,x,y,w,h,z}} style={{borderRadius:13}}/>
 </div>
}
function Actions({turn=false}:{turn?:boolean}){
 const f=useCurrentFrame();
 const first=f<53, src=turn?'turn':first?'before':'bet';
 const z=1.8, left=8, top=88;
 const offset=turn?tween(f,165,181,26,0):0;
 const w=800, h=444;
 const X=(x:number)=>(x-left)*z, Y=(y:number)=>(y-top)*z;
 const k=turn?tween(f,164,182,.935,1):tween(f,87,106,1,.89);
 const alpha=turn?tween(f,164,171)*tween(f,224,234,1,0):tween(f,92,103,1,0);
 const blur=turn?tween(f,222,231,0,12):tween(f,89,98,0,10);
 const targetY=first?365:430;
 return <div style={{...pos((1920-w*z)/2,135+offset,w*z,h*z),opacity:alpha,filter:blur>0?'blur('+blur+'px)':'none',transform:`perspective(2000px) rotateY(${turn?tween(f,164,187,6,0)+tween(f,220,240,0,-6):tween(f,0,35,-4,0)+tween(f,87,106,0,-9)}deg) scale(${k})`}}>
  <Crop {...{src,x:left,y:top,w,h,z}} style={glass}/>
  <div style={{...pos(0,0,w*z,h*z),borderRadius:24,background:turn?'linear-gradient(112deg,#fff0 30%,#fff8 100%)':'linear-gradient(90deg,#fff0 27%,#fff7 70%,#fffc 100%)'}}/>
  <div style={{...pos(218*z,401*z,(w-218)*z,43*z),background:'linear-gradient(transparent,#fff 78%)',borderBottomRightRadius:26}}/>
  {turn&&<div style={{...pos(0,407*z,218*z,37*z),background:'linear-gradient(transparent,#fff 60%)',borderBottomLeftRadius:26}}/>}
  {!turn?<><Lift src={src} x={18} y={targetY} w={191} h={40} z={z} left={X(18)} top={Y(targetY)} amount={first?tween(f,7,24):tween(f,55,69)} boost={.075}/>
   <Cursor x={X(tween(f,3,39,300,193)+tween(f,54,79,0,-97))} y={Y(tween(f,3,39,319,390)+tween(f,54,79,0,60))} press={first?49:87} fade={tween(f,0,8)*tween(f,89,95,1,0)}/>
  </>:<>
   <Lift src={src} x={18} y={291} w={191} h={36} z={z} left={X(18)} top={Y(291)} amount={tween(f,166,175)*tween(f,181,191,1,0)} boost={.04}/>
   <Lift src={src} x={235} y={134} w={62} h={50} z={z} left={X(235)} top={Y(134)} amount={tween(f,185,205)} boost={.075}/>
  </>}
 </div>
}
function Choose(){
 const f=useCurrentFrame(),p=tween(f,89,103), q=tween(f,166,178);
 const z=1.69,w=675*z,h=460*z;
 return <div style={{...pos((1920-w)/2,139+30*(1-p),w,h),clipPath:'inset('+((1-p+q)*61-11)+'% -11% round 20px)',transform:`perspective(1700px) translateY(${28*(1-p)-18*q}px) rotateX(${(1-p)*12-q*8}deg) scale(${.84+.16*p+.05*q})`}}>
  <Crop src="call" x={383} y={235} w={675} h={460} z={z} style={{...glass,borderRadius:20}}/>
  <Lift src="call" x={528} y={488} w={43} h={46} z={z} left={145*z} top={253*z} amount={tween(f,120,144)} boost={.26}/>
  <Cursor x={tween(f,104,150,126,181)*z} y={tween(f,104,150,321,288)*z} press={163} fade={tween(f,100,110)*tween(f,164,171,1,0)}/>
 </div>
}
function Compare({right}:{right:boolean}){
 const f=useCurrentFrame(), p=tween(f,222,241),src=right?'turn':'before';
 
 const emphasis=tween(f,right?251:235,right?268:248);
 return <div style={{...pos((right?1050:190)+(right?1:-1)*42*(1-p),139,680,772),clipPath:'inset(-12% '+((1-p)*62-12)+'% round 24px)',transform:`perspective(1620px) rotateY(${(right?-1:1)*23*(1-p)}deg) scale(${.9+p*.1})`}}>
   <div style={{...pos(0,0,680,772),background:'#fff',...glass}}>
    <div style={{...pos(28,18,620,46),display:'flex',alignItems:'center',gap:14,color:ink,fontSize:32,fontWeight:700}}>
     <span style={{width:9,height:30,borderRadius:5,background:right?coral:'#a5b0b9'}}/>{right?'转牌':'翻牌'}
     <span style={{fontSize:25,color:'#536979',marginLeft:'auto',fontWeight:500}}>OOP</span>
    </div>
    <Crop src={src} x={1088} y={95} w={337} h={109} z={1.87} style={{left:25,top:81,borderRadius:14}}/>
    <Crop src={src} x={232} y={132} w={194} h={105} z={3.27} style={{left:23,top:311,borderRadius:10}}/>
    <div style={{...pos(24,667,632,1),background:'#e5e7e8'}}/>
    <div style={{...pos(32,667,616,104),display:'flex',alignItems:'center',fontSize:31,color:ink,fontWeight:600}}>AA 范围占比
     <span style={{marginLeft:'auto',fontFamily:'Arial',fontWeight:700,fontSize:65,letterSpacing:-2,color:right?'#dd481f':ink}}>{right?'2.4%':'2.1%'}</span>
    </div>
   </div>
   <Lift src={src} x={235} y={134} w={62} h={50} z={3.27} left={33} top={318} amount={emphasis} boost={.035}/>
 </div>
}
function Pictures(){
 const f=useCurrentFrame();
 return <>
  {f<104&&<Actions/>}
  {f>=164&&f<240&&<Actions turn/>}
  {f>89&&f<178&&<Choose/>}
  {f>=223&&<>
  <Compare right={false}/><Compare right/>
  <svg width={102} height={50} style={{...pos(909,510),opacity:tween(f,236,251)}}><path d="M8 25 H90 M68 4 L90 25 L68 46" stroke={coral} strokeWidth="7" fill="none" strokeLinecap="round" strokeLinejoin="round"/></svg>
  </>}
 </>;
}
type Voice=keyof typeof lines;
function Script({voice}:{voice:Voice}){
 const {fps}=useVideoConfig();
 const captions:Caption[]=lines[voice];
 const f=useCurrentFrame();
 const current=captions.find(c=>f*1000/fps>=c.startMs-.49&&f*1000/fps<c.endMs-.49);
 return <div style={{...pos(0,951,1920,86),fontSize:50,fontWeight:700,color:ink,display:'flex',alignItems:'center',justifyContent:'center',letterSpacing:1.4}}>{current?.text}</div>;
}
export function Proof({voice}:{voice:Voice}){
 return <AbsoluteFill style={{fontFamily:font,backgroundColor:'#fff9f2'}}>
  <Surface/><Mast/><Pictures/><Script voice={voice}/>
  <Sequence name="翻牌下注与跟注" from={9}><Audio src={staticFile('vo/'+voice+'-flop.wav')}/></Sequence>
  <Sequence name="选牌" from={101}><Audio src={staticFile('vo/'+voice+'-queen.wav')}/></Sequence>
  <Sequence name="比较 AA" from={177}><Audio src={staticFile('vo/'+voice+'-aa.wav')}/></Sequence>
  <Audio src={staticFile('vo/accents.wav')}/>
 </AbsoluteFill>;
}
