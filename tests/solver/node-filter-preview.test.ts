import assert from "node:assert/strict";
import { test } from "node:test";
import {filterPreview,filterPreviewWidth,knownFilterMass} from "../../src/modules/analysis/node-filter-preview";
import { matchesEquityFilter } from "../../src/modules/analysis/workbench-data";
import {classifyCombo} from "../../src/modules/analysis/hand-classification";

test("filter bars normalize only width; keep mass and conditional colors",()=>{
 const row={conditionalProbability:.25,allocation:[.2,.8]};
 const data=filterPreview([row], knownFilterMass([row,{conditionalProbability:.75,allocation:[1,0]}]),2);
 assert.deepEqual(data,{share:.25,mix:[.2,.8]});
 assert.equal(filterPreviewWidth(data.share,false),.25);
 assert.equal(filterPreviewWidth(data.share,true),1);
 assert.deepEqual(row,{conditionalProbability:.25,allocation:[.2,.8]});
 assert.deepEqual(filterPreview([{conditionalProbability:null,allocation:[.3,.7]}],1,2),{share:null,mix:null});
});
test("unknown equity is never a low number, and bucket boundaries meet once",()=>{
 assert.equal(matchesEquityFilter(null,"0-30"),false);
 assert.equal(matchesEquityFilter(0,"0-30"),true);
 assert.equal(matchesEquityFilter(.69999,"60-70"),true);
 assert.equal(matchesEquityFilter(.7,"60-70"),false);
 assert.equal(matchesEquityFilter(.7,"70-80"),true);
 assert.equal(matchesEquityFilter(1,"90-100"),true);
});
test("made without a draw does not pollute the unmade bucket, but pair plus flush draw survives",()=>{
 const board=["8h","7h","2c"];
 assert.ok(!classifyCombo("8c3d",board)?.draws.includes("无直接听牌"));
 assert.ok(classifyCombo("2hAh",board)?.draws.includes("\u540c\u82b1\u542c\u724c"));
 const connected=classifyCombo("6d5c",board)?.draws;

 assert.ok(connected?.includes("顺子多出路听牌"));

});
