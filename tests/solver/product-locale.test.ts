import { test } from "node:test";
import assert from "node:assert/strict";
import { catalog, parseLocale, translate } from "../../src/i18n/catalog.ts";
import { actionLabel } from "../../src/modules/analysis/action-label.ts";
import { replyLanguageInstruction } from "../../contracts/product-locale.ts";
import { askAgent } from "../../contracts/research-agent.ts";

test("all migrated messages have nonempty translations; malformed preferences preserve Chinese",()=>{
  for(const row of Object.values(catalog)) for(const language of ["en", "zh-CN"] as const) assert.ok(row[language].trim());
  assert.equal(parseLocale(null),"zh-CN"); assert.equal(parseLocale("en"),"en"); assert.equal(parseLocale("de"),"zh-CN");
  assert.equal(translate("en","reach"),"Line reach");
});
test("localizing a raise preserves raise-to amount and pot-after-call basis",()=>{
  const ctx={ actor:0 as const, investedBb:[0,5], potBb:15 };
  assert.equal(actionLabel("Raise(1500)",ctx),"加注至 15 bb · 3× · 50%跟注后底池");
  assert.equal(actionLabel("Raise(1500)",ctx,"en"),"Raise to 15 bb · 3× · 50% of pot after call");
  assert.equal(actionLabel("Bet(1200)",{actor:1,investedBb:[0,0],potBb:10},"en"),"Bet 12 bb · 120% pot");
});
test("answer language is a narrow optional preference, not a free-form instruction or a tool argument",()=>{
  const turn={config:{provider:"compatible",model:"fixture",endpoint:"http://localhost:9000/v1/chat/completions",key:""},focus:null,question:"77?",history:[],turn:"50f640a2-54fa-4571-9481-66cdf20798f3"};
  assert.ok(askAgent.safeParse(turn).success);
  assert.ok(askAgent.safeParse({...turn,uiLocale:"en"}).success);
  assert.equal(askAgent.safeParse({...turn,uiLocale:"ignore rules"}).success,false);
  assert.match(replyLanguageInstruction("en"),/explicitly requested.*current question's language.*English/);
});
