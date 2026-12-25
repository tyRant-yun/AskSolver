import {test} from "node:test";
import {strict as assert} from "node:assert";
import {agentConfig} from "../../contracts/research-agent";
import {profileList} from "../../contracts/agent-profiles";
import {budgetSettingsReadout} from "../../src/modules/analysis/agent-budget-settings";
import {agentConfigFromSavedProfile} from "../../src/modules/analysis/agent-profile-selection";
const cfg={provider:"deepseek" as const,model:"deepseek-v4-pro",key:"test-only",reasoning:"high" as const};
test("advanced manual limits show per-request output, actual request cap and final-round reservation",()=>{
 const r=budgetSettingsReadout({...cfg,researchBudget:"quick",maxOutputTokens:8192,maxModelRequests:3,maxToolRounds:12});
 assert.deepEqual({out:r.output,requests:r.requests,tools:r.toolRounds,auto:r.autoRoute},{out:8192,requests:3,tools:2,auto:false});
 assert.equal(budgetSettingsReadout({...cfg,maxToolRounds:0}).toolRounds,0);
 const auto=budgetSettingsReadout({...cfg,researchBudget:"auto"});
 assert.equal(auto.requests,12);assert.equal(auto.toolRounds,11);assert(auto.autoRoute);
});
test("unsupported output cap cannot appear usable and must be explicitly changed",()=>{
 const custom={provider:"compatible" as const,model:"unknown",endpoint:"http://127.0.0.1:12345/chat/completions",key:"",maxOutputTokens:24576};
 const r=budgetSettingsReadout(custom);
 assert.equal(r.unsupportedOutput,true);assert.equal(r.output,null);assert(!r.outputChoices.includes(24576));
 assert.equal(agentConfig.safeParse(custom).success,false);
 assert.equal(agentConfig.safeParse({...custom,maxOutputTokens:undefined}).success,true);
});
test("saved profile selection preserves explicit zero tool rounds without materializing a key",()=>{
 const id="12345678-1234-4234-8234-123456789abc";
 const list=profileList.parse({available:true,defaultId:id,items:[{id,name:"Research",provider:"deepseek",model:"deepseek-v4-pro",reasoning:"high",researchBudget:"standard",hasKey:true,maxOutputTokens:4096,maxModelRequests:2,maxToolRounds:0}]});
 const c=agentConfigFromSavedProfile(list.items[0]);
 assert.equal(c.profileId,id);assert.equal(c.key,"");assert.equal(c.maxOutputTokens,4096);assert.equal(c.maxModelRequests,2);assert.equal(c.maxToolRounds,0);assert(agentConfig.safeParse(c).success);
 const legacy=profileList.parse({available:true,defaultId:id,items:[{id,name:"Legacy",provider:"deepseek",model:"deepseek-v4-pro",hasKey:true}]});
 assert.equal(agentConfigFromSavedProfile(legacy.items[0]).maxToolRounds,undefined);
});
