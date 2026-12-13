import {test} from "node:test";
import assert from "node:assert/strict";
import {
  classifyCombo,emptyNodeFilters,filterNodeRows,flopOnlyDrawLabels,nodeFilterSchema,
} from "../../src/modules/analysis/hand-classification.ts";

const flop=["8h","7d","2c"];
const c=(hand:string,board=flop)=> {
  const out=classifyCombo(hand,board);
  assert.ok(out,hand+" invalid with "+board);
  return out;
};
test("flop-only backdoor flush: one/two private cards, no overlap with direct/made flush",()=>{
  assert.ok(c("AhKh").draws.includes("双手牌后门同花"));
  assert.ok(c("AhKh").draws.includes("无直接听牌"));
  assert.ok(!c("AhKd").draws.includes("单手牌后门同花"));
  assert.ok(c("AhKd",["8h","7h","2c"]).draws.includes("单手牌后门同花"));
  assert.ok(c("AhKd",["8h","7h","2h"]).draws.includes("同花听牌"));
  assert.ok(!c("AsKd",["8h","7h","2h"]).draws.some(x=>flopOnlyDrawLabels.some(y=>y===x && y!=="后门顺")));
  for(const row of [c("AhKh",["8h","7h","2h"]),c("AhKh",[...flop,"3s"]),c("AhKh",[...flop,"3s","4s"])]) {
    assert.ok(!row.draws.includes("双手牌后门同花"));
    assert.ok(!row.draws.includes("单手牌后门同花"));
  }
});
test("backdoor straight includes wheel and nonwheel, not direct/made or board-only",()=>{
  assert.ok(c("As3d").draws.includes("后门顺")); // A23 need 4 and 5
  assert.ok(c("As3d",["2c","4h","7d"]).draws.includes("卡顺听牌"));
  assert.ok(!c("As3d",["2c","4h","7d"]).draws.includes("后门顺"));
  assert.ok(c("Ts3d").draws.includes("后门顺")); // 7/8/T needs 6/9 or 9/J
  assert.ok(!c("QsKd",["2c","3h","4d"]).draws.includes("后门顺")); // A/5 completes board only
  assert.ok(!c("6s5d",["8h","7d","4c"]).draws.includes("后门顺"));
  assert.equal(c("6s5d",["8h","7d","4c"]).made,"顺子");
  assert.ok(!c("As3d",[...flop,"9s"]).draws.includes("后门顺"));
});
test("overcards are independent from made class; A/K high require private rank contribution",()=>{
  assert.equal(c("AsKd").detail,"A高");
  assert.equal(c("KsQd").detail,"K高");
  assert.equal(c("KsQd",["Ah","7d","2c"]).detail,undefined);
  assert.ok(c("AsKd").draws.includes("两张高张"));
  assert.ok(c("As3d").draws.includes("一张高张"));
  assert.equal(c("As8s").detail,"顶对");
  assert.ok(c("As8s").draws.includes("一张高张"));
  assert.ok(!c("9s9d").draws.includes("两张高张"));
  assert.ok(!c("AsKd",[...flop,"9s","3h"]).draws.includes("两张高张"));
});
test("one-pair details preserve legacy middle/bottom, board-only pair and pocket/set distinctions",()=>{
  assert.deepEqual(c("As7s").details,["中底对","中对"]);
  assert.deepEqual(c("As2s").details,["中底对","底对"]);
  assert.equal(c("9s9d").detail,"口袋超对");
  assert.equal(c("3s3d").detail,"口袋中低对");
  assert.equal(c("8s8d").detail,"暗三条");
  assert.equal(c("As8s",["8h","8d","2c"]).detail,"明三条");
  assert.equal(c("AsKs",["8h","8d","2c"]).detail,"公牌对");
  const two=c("As2s",["8h","8d","2c"]);
  assert.equal(two.made,"两对");
  assert.ok(!two.details.includes("底对"));
  assert.equal(classifyCombo("AhKhs",flop),null);
});
test("OR within facet and AND across facets; no weight or EQ rewriting",()=>{
  const rows=[
    {combo:"Ah2h",equity:0.51,allocation:[1,0]}, // bottom pair + BDFD
    {combo:"As7s",equity:0.49,allocation:[0,1]}, // middle pair + one over
    {combo:"AsKd",equity:0.50,allocation:[1,0]}, // high card, neither selected pair
  ];
  const f={...emptyNodeFilters,madeDetail:["底对","中对"] as const,draws:["双手牌后门同花","一张高张"] as const};
  const typed=nodeFilterSchema.parse(f);
  assert.deepEqual(filterNodeRows(rows,flop,["x","b"],typed),rows.slice(0,2));
  assert.deepEqual(filterNodeRows(rows,flop,["x","b"],{...typed,actions:["x"]}),[rows[0]]);
  assert.deepEqual(filterNodeRows(rows,flop,["x","b"],{...typed,madeDetail:["中底对"]}),rows.slice(0,2));
  for(const equity of ["50-60","60-70","70-80","80-90","90-100","50-75","75-100"])
    assert.equal(nodeFilterSchema.parse({...emptyNodeFilters,equity}).equity,equity);
});



test("no-direct-draw excludes made pairs and direct draws retain the made-pair label",()=>{
  const dry=c("AdKd",["Ac","7s","2h"]);
  assert.ok(!dry.draws.includes("无直接听牌"));
  const flushPair=c("AhKh",["Ac","7h","2h"]);
  assert.ok(flushPair.draws.includes("同花听牌"));
  assert.ok(flushPair.draws.includes("带顶对听牌"));
  assert.ok(!flushPair.draws.includes("无直接听牌"));
});
