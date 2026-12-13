import fs from 'node:fs';
const clock=t=>new Date(t).toISOString().slice(11,23).replace('.',',');
const db={};
for(const voice of ['Serena','Uncle_Fu']){
 const b=voice==='Uncle_Fu';
 const cues=[[6,100,'点 1/3 底池，再点跟注。'],[100,177,'下一张，选红桃 Q。'],[177,b?270:262,'看左上角，口袋 A 的范围占比'],[b?270:262,348,'升到了 2.4%。']];
 const ms=f=>Math.round(f*1000/30);
 db[voice]=cues.map(([a,z,text])=>({text,startMs:ms(a),endMs:ms(z),timestampMs:null,confidence:null}));
 fs.writeFileSync('out/'+voice+'.srt',db[voice].map(({text,startMs,endMs},i)=>[i+1,clock(startMs)+' --> '+clock(endMs),text].join('\n')).join('\n\n')+'\n');
}
fs.writeFileSync('src/cues.json',JSON.stringify(db,null,2));
