import test from "node:test";
import assert from "node:assert/strict";
import { buildTestPlan } from "../../scripts/test-impact-plan.mjs";

const head = "a".repeat(40);
const cases = [
  ["docs-only","product","docs/guide.md",["docs"],["browser","native","gpu-artifact","cpu-performance","provider","pack"]],
  ["site-only","product","scripts/site/guides.mjs",["site"],["native","gpu-artifact","provider","update"]],
  ["locale","product","src/i18n/product-locale.ts",["product-contracts","browser","native"],["cpu-performance","gpu-performance","provider"]],
  ["native bridge","product","desktop/IndependentCpuDesktop.cs",["native","pack"],["cpu-performance","gpu-performance","provider"]],
  ["CPU math","core","src/cpu/compact/terminal.rs",["cpu-correctness","cpu-artifact","archive"],["gpu-artifact","gpu-performance","provider"]],
  ["GPU kernel","core","cuda/worker/kernels/showdown.cu",["gpu-correctness","gpu-artifact","gpu-performance","archive"],["cpu-artifact","cpu-performance","provider"]],
  ["archive format","core","study/store.py",["archive","cpu-artifact","gpu-artifact"],["provider","update"]],
  ["provider API","product","runtime/research/provider-stream.ts",["provider","browser","product-contracts"],["cpu-artifact","gpu-artifact","cpu-performance","gpu-performance"]],
  ["manual budget contract","product","contracts/research-budget.ts",["provider","browser","product-contracts"],["cpu-artifact","gpu-artifact","cpu-performance","gpu-performance"]],
  ["manual budget profile","product","contracts/agent-profiles.ts",["provider","browser","product-contracts"],["cpu-artifact","gpu-artifact","cpu-performance","gpu-performance"]],
  ["manual budget UI","product","src/modules/analysis/AgentBudgetSettings.tsx",["provider","browser","product-contracts"],["cpu-artifact","gpu-artifact","cpu-performance","gpu-performance"]],
  ["solver schema pin","product","contracts/solver/engine.ts",["cpu-artifact","gpu-artifact","archive","pack","review"],["provider","cpu-performance","gpu-performance"]],
  ["release scripts","product","desktop/update-release.mjs",["pack","update","native"],["provider","gpu-performance","cpu-performance"]],
  ["changed journey","product","tests/journeys/english-preview.spec.ts",["changed-tests","browser","product-contracts"],["provider","gpu-performance"]],
  ["unknown shared dependency","product","runtime/other.ts",["review","product-contracts"],["provider","gpu-performance","notice-browser"]],
  ["notice runtime","product","runtime/notices.ts",["product-contracts","notice-browser"],["browser","native","provider","gpu-artifact","cpu-artifact"]],
  ["notice renderer","product","src/app/NoticeCenter.tsx",["product-contracts","notice-browser"],["browser","provider","gpu-performance","compute-browser"]],
  ["compute jobs UI","product","src/app/ComputeJobs.tsx",["product-contracts","compute-browser"],["provider","gpu-performance"]],
  ["compute ownership","product","runtime/desktop-compute-jobs.ts",["product-contracts","compute-browser"],["provider","gpu-performance"]],
  ["trace opt-in settings","product","src/modules/analysis/AgentProfiles.tsx",["product-contracts","agent-trace-browser"],["gpu-performance","cpu-performance"]],
  ["other renderer","product","src/modules/analysis/Workbench.tsx",["product-contracts","browser"],["notice-browser","provider"]],
  ["shared shell","product","src/app/ProductShell.tsx",["product-contracts","browser","notice-browser"],["provider","gpu-performance"]],
  ["shared runtime","product","runtime/server.ts",["product-contracts","browser","notice-browser"],["provider","gpu-performance"]],
  ["receipt source","product","runtime/jobs/research.ts",["product-contracts","notice-browser"],["provider","gpu-performance"]],
];
test("impact selection requires the affected witness and does not launch unrelated heavy work", () => {
  for (const [label,repo,path,required,irrelevant] of cases) {
    // Existing field-acceptance is a dependency of the CLI; these synthetic
    // IDs exercise how its result is consumed without reimplementing its classifier.
    const fieldChecks = () => label === "locale" ? ["LOC-SITE","LOC-PERSIST","LOC-SETUP"] : [];
    const plan = buildTestPlan({changes:[{repo,path}],head,fieldChecks});
    const state = id => plan.rows.find(r=>r.id===id)?.status;
    for(const id of required) assert.equal(state(id),"run",label+": "+id);
    for(const id of irrelevant) assert.equal(state(id),"not-required",label+": "+id);
  }
});

test("missing required capability or rejected receipt is not a pass; exact verified field receipt is reusable only for its own witness", () => {
  const args = {changes:[{repo:"product",path:"src/i18n/product-locale.ts"}], head, fieldChecks:()=>["LOC-PERSIST","LOC-SETUP"]};
  const plan = buildTestPlan({...args,available:["browser"],verifiedFieldIds:["LOC-SETUP"]});
  assert.equal(plan.rows.find(r=>r.id==="native").status,"blocked");
  assert.equal(plan.rows.find(r=>r.id==="browser").status,"run");
  assert.deepEqual(plan.fields.map(r=>r.status),["blocked","reuse"]);
  const rejected = buildTestPlan({...args,receiptFailed:true,verifiedFieldIds:["LOC-SETUP"]});
  assert.ok(rejected.fields.every(r=>r.status==="blocked"));
  const release = buildTestPlan({changes:[],head,stage:"release"});
  for (const id of ["pack","update","native","browser","archive","cpu-artifact","gpu-artifact","compute-browser"]) assert.equal(release.rows.find(r=>r.id===id).status,"run");
  assert.equal(release.rows.find(r=>r.id==="provider").status,"not-required");
  assert.equal(release.rows.find(r=>r.id==="notice-browser").status,"run");
  const notices=buildTestPlan({changes:[{repo:"product",path:"runtime/notices.ts"}],head,available:["node/python"]});
  assert.equal(notices.rows.find(r=>r.id==="notice-browser").status,"blocked");
  assert.ok(notices.deterministic.testFiles.includes("tests/solver/notices.test.ts"));
  assert.deepEqual(notices.deterministic.groups,["ui"]);
  assert.throws(()=>buildTestPlan({...args,head:"main"}));
});

test("known release changes keep package acceptance without repeating unrelated solver work", () => {
  const plan = buildTestPlan({changes:[{repo:"product",path:"scripts/site/guides.mjs"}],head,stage:"release"});
  const selected = plan.rows.filter(r=>r.status==="run").map(r=>r.id);
  assert.deepEqual(selected.sort(), ["native","pack","site","update"]);
  assert.deepEqual(plan.browserJourneys, []);
  const helper = buildTestPlan({changes:[{repo:"product",path:"scripts/product-delivery.mjs"}],head});
  assert.deepEqual(helper.rows.filter(r=>r.status==="run").map(r=>r.id), ["changed-tests"]);
});
