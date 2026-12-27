import {test} from "node:test";
import assert from "node:assert/strict";
import {decisionBaseBb, type OpponentResult} from "../../contracts/research-opponent-report.ts";
import {deviationRule} from "../../contracts/research-opponent.ts";
import {pct, signed, handDraft, manual, meanings, newRule, passiveProfile, refineSweep} from "../../src/modules/analysis/constraints/opponent-model.ts";
import {operations,researchOperations} from "../../contracts/research.ts";
import {experimentPlan, experimentVersion, modelVersion, preset} from "../../contracts/research-opponent.ts";

const input={
  "studyId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "root": [],
  "path": [],
  "mode": "response",
  "rounds": 1,
  "rule": {
    "kind": "opponent",
    "version": experimentVersion,
    "policySha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "targetPctPot": 0.1,
    "model": {
      "version": modelVersion,
      "name": "河牌诈唬偏少",
      "seat": 0,
      "conflict": "reject",
      "rules": [
        {
          "id": "less",
          "preset": "underbluff",
          "street": "river",
          "path": [],
          "action": "bet",
          "filter": "bluff",
          "method": "frequency",
          "change": -1,
          "redistribute": "passive"
        }
      ],
      "overrides": []
    },
    "scenarios": [
      {
        "scale": 0.2,
        "weight": 1
      },
      {
        "scale": 0.5,
        "weight": 1
      }
    ],
    "observe": [
      1
    ],
    "inspect": {
      "index": 0,
      "offset": 0
    }
  }
};

test("an opponent model never accepts duplicate rules, unbound paths or impossible percentages",()=>{
  assert.deepEqual(experimentPlan.parse(input),input);
  assert.equal(preset.options.length,20);
  assert.equal(decisionBaseBb({potCbb:266,callCbb:66}),1);
  assert.equal(decisionBaseBb({potCbb:17500,callCbb:2500}),75);
  assert.notEqual(pct(.000034,2),"0%");
  assert.match(signed(-.00000531),/^-0\.00000531/);
  for(const mutate of [
    (p:typeof input)=>p.rule.model.rules.push(p.rule.model.rules[0]),
    (p:typeof input)=>p.rounds=2,
    (p:typeof input)=>p.rule.model.rules[0].method="share",
    (p:typeof input)=>p.rule.inspect.index=2,
    (p:typeof input)=>p.rule.scenarios.reverse(),
    (p:typeof input)=>p.rule.policySha256="stale",
    (p:typeof input)=>p.rule.scenarios[0].weight=0,
  ]){
    const p=structuredClone(input);
    mutate(p);
    assert.equal(experimentPlan.safeParse(p).success,false);
  }
  assert(!experimentPlan.safeParse({...input,root:[0]}).success);
  assert(!experimentPlan.safeParse({...input,paired:{}}).success);
});

test("only an interface that understands a model may approve one",()=>{
  assert.deepEqual(researchOperations["constraint.preview"].parse(input),input);
  const submission={plan:input,previewId:"c".repeat(64),intentId:crypto.randomUUID(),requestId:crypto.randomUUID()};
  assert.deepEqual(researchOperations["experiment.submit"].parse(submission),submission);
  assert(!operations["experiment.submit"].safeParse(submission).success);
  for(const extra of [{referencePolicy:"decoded"},{paired:{}},{studyId:"wrong"}])
    assert(!researchOperations["constraint.preview"].safeParse({...input,...extra}).success);
});

test("every stereotype expands into an explicit editable rule, including six underbluff definitions",()=>{
  for(const p of preset.options) assert(deviationRule.safeParse(newRule(p,"sample")).success,p);
  const all=meanings.map(({filter,method,change})=>deviationRule.parse({...newRule("underbluff","u"),filter,method,change}));
  assert.equal(new Set(all.map(x=>JSON.stringify(x))).size,6);
  assert.equal(passiveProfile().filter(x=>x.street==="turn").length,2);
  const plan=experimentPlan.parse(input);
  const edited=manual(plan,[],["check","bet-to:100"],"QcQd",[.8,.2]);
  assert.equal(plan.rule.model.overrides.length,0);
  assert.deepEqual(edited.rule.model.overrides[0].rows.QcQd,[.8,.2]);
  assert.throws(()=>manual(edited,[],["check","bet-to:50"],"QcQd",[.5,.5]));
  assert.throws(()=>manual(edited,[],["check","bet-to:100"],"QcQd",[.5,.7]));
  assert.deepEqual(manual(edited,[],["check","bet-to:100"],"QcQd",null),plan);
});

test("adaptive samples keep the original points, total weight and mean strength",()=>{
  const plan=experimentPlan.parse(input);
  plan.rule.scenarios=[0,.25,.5,.75,1].map((scale,i)=>({scale,weight:i+1}));
  const receipt={plan,variants:plan.rule.scenarios.map(x=>({...x,deltaBb:x.scale})),rootPotCbb:200,
    hero:{intervalChanges:[0,1,0,0]}} as unknown as OpponentResult;
  const revised=refineSweep(receipt)!;
  const a=plan.rule.scenarios,b=revised.rule.scenarios;
  assert(b.some(x=>x.scale===.375));
  assert.equal(a.length,5);
  assert(a.every(x=>b.some(y=>y.scale===x.scale)));
  for(const weighted of [false,true]){
    const sum=(v:typeof a)=>v.reduce((s,x)=>s+x.weight*(weighted?x.scale:1),0);
    assert.equal(sum(a),sum(b));
  }
});

test("manual edits preserve the exact source number in untouched cells",()=>{
  const before=[.07000000000000002, 1e-19, .9299999999999999];
  const values=before.map(n=>String(n*100));
  assert.equal(handDraft(before,values).pending,false);
  assert.deepEqual(handDraft(before,values).mix,before);
  values[0]="20";
  values[2]="80";
  const edited=handDraft(before,values);
  assert.equal(edited.pending,true);
  assert.deepEqual(edited.mix,[.2,1e-19,.8]);
  values[1]="";
  const cleared=handDraft(before,values);
  assert.equal(cleared.pending,true);
  assert(Number.isNaN(cleared.mix[1]));
});
