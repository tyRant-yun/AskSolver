"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {createConditionalStudyApi}=require("../../runtime/analysis/offline-conditional-study.cjs");
const fixture=process.env.RIVERLINE_TEST_CONDITIONAL_STUDY_DIR;
test("a missing optional conditional archive does not affect other sources",()=>{
 a.equal(createConditionalStudyApi(undefined),undefined);
});
test("read real conditional policy through a second raise and dealt river without unsupported value fields", {skip:!fixture},()=>{
 const source=createConditionalStudyApi(fixture), [entry]=source.catalog().entries;
 const root=source.view(entry.key,null,null);
 a.equal(root.conditionalStudy.rounds,448);
 a.deepEqual(root.menu.map(x=>x.sizeCbb),[-1,400,660,1000,1500,2000,2400]);
 a(Math.abs(root.menu[1].frequency-0.16622)<0.000001);
 const first=source.view(entry.key,"1",null), second=source.view(entry.key,"1.2",null);
 a.equal(first.menu[2].sizeCbb,1800);a.equal(second.menu[2].sizeCbb,4600);
 const defense=source.view(entry.key,"1.2.2",null);
 a.deepEqual(defense.stacksBb,[44,72]);
 a.deepEqual(defense.menu.map(r=>r.action),["Fold","Call","AllIn(9000)"]);
 const river=source.view(entry.key,"1.2.2.1.35",null);
 a.equal(river.publicBoard.at(-1),"Jh");a.deepEqual(river.stacksBb,[44,44]);
 a(river.rows.length>0&&river.rows.every(r=>!r.combo.includes("Jh")&&r.evBb===null&&r.equity===null));
 a.equal(source.riverProtocol(entry.key,river.path.join("."),river.identity),null);
 a.throws(()=>source.riverRequest(),{code:"RIVER_UNSUPPORTED_GAME"});
 a.throws(()=>source.equity(),{code:"EQUITY_UNAVAILABLE"});
 a.throws(()=>source.view(entry.key,"1.99",null),{code:"INVALID_PATH"});
});

test("conditional reach uses its actual inherited entry and never claims a flop-wide denominator", {skip:!fixture},()=>{
 const s=createConditionalStudyApi(fixture),[entry]=s.catalog().entries;
 const expect=[1,0.16622025,0.012319587,0.0001766226,0.0000899954,0.00000196156];
 const cases=["","1","1.2","1.2.2","1.2.2.1","1.2.2.1.35"];
 for(const [i,path]of cases.entries()){
  const v=s.view(entry.key,path,null);
  a(Math.abs(v.actionHistory.fullProduct-expect[i])<2e-8);
  a.equal(v.conditionalStudy.fullFlopDenominator,undefined);
 }
 const root=s.view(entry.key,"",null);
 a.deepEqual(root.conditionalReachSummary,{ownRetention:1,jointGivenBoard:1});
 const river=s.view(entry.key,cases.at(-1),0),ri=s.view(entry.key,cases.at(-1),1);
 a(river.lineReachInputs.length>0&&river.lineReachInputs.every(r=>r.denominator>0&&r.numerator>=0&&r.numerator<=r.denominator));
 a(river.rows.every(r=>!r.combo.includes("Jh")&&(r.ownReachWeight>0||r.availability==="unreachable")));
 a(Math.abs(river.conditionalReachSummary.jointGivenBoard-ri.conditionalReachSummary.jointGivenBoard)<1e-14);
 a(river.actionHistory.fullProduct>0&&river.actionHistory.fullProduct<0.0001);
});
