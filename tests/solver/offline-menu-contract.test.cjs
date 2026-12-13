"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {parseMenu,parseFrame,targetActions,validateGraph}=require("../../runtime/analysis/offline-menu-contract.cjs");
const six="2000,3300,5000,7500,10000,12000";
const rules={schema:"nlhe-hu-centibb/1",autoSprNumerator:3,autoSprDenominator:2,riverFacing:"coexist"};
test("six opening sizes, two ordinary raises, low-SPR jam remains available",()=>{
 const m=parseMenu("2/"+six+"/"+six+"/5000,7000/5000,7000");
 const st={seat:0,paid:[0,0],checked:false,raises:0,last:100};
 a.deepEqual(targetActions(m,st,9000,2000,100,rules,3),[["Check",-1],...[400,660,1000,1500,2000,2400].map(x=>["Bet",x])]);
 const opts=(paid,raises,last=100,roof=9000)=>targetActions(m,{...st,paid,raises,last},roof,2000,100,rules,3);
 a.deepEqual(opts([0,400],0),[["Fold",-1],["Call",400],["Raise",1800],["Raise",2360]]);
 a.deepEqual(opts([400,1800],1,1400),[["Fold",-1],["Call",1800],["Raise",4600],["Raise",5720],["Raise",9000]]);
 a.deepEqual(opts([1800,4600],2,2800),[["Fold",-1],["Call",4600],["Raise",9000]]);
 a.deepEqual(opts([0,400],2,100,4600),[["Fold",-1],["Call",400],["Raise",4600]]);
 a.deepEqual(opts([0,400],2,100,4601),[["Fold",-1],["Call",400]]);
 a.throws(()=>parseMenu("2/"+six+"/"+six+"/@3:5000/7000"));
 a.throws(()=>parseMenu("2/2000,2000/"+six+"/5000/7000"));
});
test("frame validation rejects malformed or substituted ranges and invalid topology",()=>{
 const line="2/"+six+"/"+six+"/5000,7000/5000,7000";
 const board=["8h","7d","2c"];
 const frame=["riverline-flop-capacity/1",board.join(","),"2000","9000","100","AsKs:1","AcKd:0.45",line,line,line];
 const f=parseFrame(frame,board,rules);
 a.equal(f.menus[0].cap,2);
 a.throws(()=>parseFrame([...frame.slice(0,5),"AsKs:1,KsAs:0.5",...frame.slice(6)],board,rules));
 a.throws(()=>parseFrame([...frame.slice(0,5),"8hKs:1",...frame.slice(6)],board,rules));
 a.throws(()=>parseFrame([...frame.slice(0,5),"AsKs:2",...frame.slice(6)],board,rules));
 a.throws(()=>validateGraph({0:{kind:"d",d:3,base:0,edges:[{action:"Check",sizeCbb:-1,allIn:false,boundary:false,ch:1,card:-1}]}},[[],[]],f,0));
});
