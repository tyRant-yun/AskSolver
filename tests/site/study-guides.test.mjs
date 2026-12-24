import test from "node:test";
import assert from "node:assert/strict";
import {studyGuide,studySlugs} from "../../scripts/site/study-guides.mjs";
const link=(href,label)=>'<a href="'+href+'">'+label+'</a>';
test("four bilingual guides reuse canonical one-level routes and unique metadata",()=>{
 assert.equal(new Set(studySlugs).size,4);
 const titles=new Set(), descriptions=new Set();
 for(const slug of studySlugs)for(const en of [false,true]){
  assert.match(slug,/^study-[a-z0-9-]+\/$/);
  const t=(a,b)=>en?b:a, g=studyGuide(slug,t,link);
  assert.equal(g.steps.length,4);
  assert.match(g.aside,/github\.com\/tyRant-yun\/AskSolver(?:-Core)?\/blob\/[0-9a-f]{40}\//);
  assert.ok(g.desc && g.heading);
  titles.add(g.title); descriptions.add(g.desc);
  for(const [i,[heading,body]] of g.steps.entries()){
   assert.ok(heading.includes('id="'+['spot','compare','interpret','verify'][i]+'"'));assert.ok(body.length>25);
  }
 }
 assert.equal(titles.size,8);assert.equal(descriptions.size,8);
 assert.equal(studyGuide("unknown/",(a)=>a,link),null);
});
test("two different 77 receipts remain separate; reach basis and benchmark endpoint survive",()=>{
 const article=slug=>JSON.stringify(studyGuide(slug,(a,b)=>b,link));
 assert.match(article("study-first-query/"),/98.11%/);
 assert.doesNotMatch(article("study-first-query/"),/92.170%/);
 assert.match(article("study-bb77/"),/0.003734 bb/);assert.doesNotMatch(article("study-bb77/"),/98.11%/);
 assert.match(article("study-river-lock/"),/55.433%/);assert.match(article("study-river-lock/"),/53.529%/);
 assert.match(article("study-gpu-benchmark/"),/fresh process/);assert.match(article("study-gpu-benchmark/"),/106.09/);
});
