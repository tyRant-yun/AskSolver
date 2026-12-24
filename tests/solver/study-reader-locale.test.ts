import assert from "node:assert/strict";
import { test } from "node:test";
import { studyQuality } from "../../contracts/study-quality";
import { lockAction, lockPath } from "../../src/modules/analysis/archive-display";
import { displayChanceReportRow, chanceReportMean, type ChanceReportRow } from "../../src/modules/analysis/chance-report";
import { formatStudyText } from "../../src/i18n/study-copy";

test("presentation language does not change report card, chance mass, mixed action weights, or native EV/EQ", () => {
  const row: ChanceReportRow = { card: "Ts", probability: 1, status:"已查询",ev0:0.25,ev1:-0.25,eq0:0.42,eq1:0.58, actions:[{action:"Check",frequency:0.9999},{action:"Bet(120)",frequency:0.0001}] };
  const original = structuredClone(row);
  const stripLabels = (r:ReturnType<typeof displayChanceReportRow>) => ({...r, actions:r.actions.map(({action,frequency})=>({ action,frequency }))});
  const en = displayChanceReportRow(row,undefined,100,"en");
  const zh = displayChanceReportRow(row,undefined,100,"zh-CN");
  assert.equal(en.actions[0].label,"Check");
  assert.notEqual(zh.actions[0].label, en.actions[0].label);
  assert.deepEqual(stripLabels(en),stripLabels(zh));
  assert.deepEqual(row,original);
  assert.equal(chanceReportMean([row],1,"ev0"),0.25);
  assert.equal(chanceReportMean([{...row,status:"零发牌概率"}],1,"ev0"),null);
});
test("study quality preserves provenance and does not manufacture missing certificates",()=>{
  assert.equal(studyQuality({},1000,"en"),"");
  const q={scoreSource:"training",targetMet:false,halfCbb:.05};
  const en=studyQuality(q,1000,"en"), zh=studyQuality(q,1000,"zh-CN");
  assert.match(en,/training · target not met/);
  assert.match(en,/0\.005%/); assert.match(zh,/0\.005%/);
});
test("known actions and path are localized without changing raw menu indices or card codes",()=>{
  const path:[number,string,number]=[0,"Ts",2];
  assert.equal(lockAction("check","en"),"Check");
  assert.equal(lockPath(path,undefined,"en"),"Root action 1 → T♠ → Action 3");
  assert.deepEqual(path,[0,"Ts",2]);
  assert.equal(formatStudyText("en","archiveDetails"),"Archive details");
});