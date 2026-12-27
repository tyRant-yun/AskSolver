// Explicit integration gate. Both inputs must be present, no stub host or solver.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, toNamespacedPath } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import engine from "../../contracts/solver/paired-lock-engine.json";
import { compactPin } from "../../runtime/go-solver-assets.ts";
import { compactTrial } from "../../runtime/engines/compact-trial.ts";
import { verifyPolicyImport } from "../../runtime/engines/policy-archive-reader.ts";
import { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import { researchService } from "../../runtime/research/service.ts";
import { experimentPlan, experimentVersion, modelVersion } from "../../contracts/research-opponent.ts";
import { opponentPreview, opponentJob } from "../../contracts/research-opponent-report.ts";
import { readOpponentReceipt } from "../../runtime/research/opponent-evidence.ts";
import { hash } from "../../runtime/store.ts";

test("verified model: real physical W1 archive, constrained and fixed replies, cancelled and reopened", async t => {
  const root=process.env.PAIRED_CANDIDATE, w1=process.env.OPPONENT_PUBLIC_W1;
  assert(root && w1,"Set PAIRED_CANDIDATE and OPPONENT_PUBLIC_W1 to a verified development payload and public W1 directory");
  const dir = mkdtempSync(join(tmpdir(), "asksolver-opponent-"));
  let allowed = true;
  // Match the verified Python root that goSolverOptions passes on Windows.
  const cpu = compactTrial({ root: toNamespacedPath(root), adapter: compactPin.adapter, pin: engine.compactManifestSha256 }, dir, undefined, undefined, true);
  const studies = new OfflineStudies(() => allowed);
  let service = researchService(studies, () => allowed, cpu);
  t.after(async () => {
    await service.close();
    await studies.close();
    await cpu.close();
    rmSync(dir, { recursive: true, force: true });
  });
  async function call(tool: string, input: unknown, compute = true) {
    const reply = await service.call(tool, input, compute);
    if (!reply.ok) assert.fail(JSON.stringify(reply));
    return reply.data;
  }
  async function denied(tool: string, input: unknown, code: string, compute = true) {
    const reply = await service.call(tool, input, compute);
    assert(!reply.ok, "Unexpected success " + tool);
    assert.equal(reply.code, code, reply.message);
  }
  async function wait(jobId: string, status: string) {
    for (let i = 0; i < 500; ++i) {
      const raw = await call("job.get", { jobId });
      const job = opponentJob.parse(raw);
      if (!["queued", "running", "cancelling"].includes(job.status)) {
        assert.equal(job.status, status, job.message);
        return job;
      }
      await delay(20);
    }
    assert.fail("No terminal job event");
  }
  assert(cpu.host.policyHost);
  const caps=z.object({lock:z.object({paired:z.object({opponentProtocol:z.literal(experimentVersion)})}).nullable()});
  assert(caps.parse(await call("capabilities.get", {})).lock);
  assert.equal(caps.parse(await call("capabilities.get", {},false)).lock,null);
  const studiesByStreet = new Map<string, string>();
  for (const street of ["flop","turn","river"]) {
    const src=join(w1,street,"policy.rls"), id=z.string().parse(JSON.parse(readFileSync(join(w1,street,"policy.json"),"utf8").replace(/^\uFEFF/,"")).manifestSha256);
    const archive=join(cpu.catalog.library,randomUUID()+".rls");
    copyFileSync(src,archive);
    const receipt=await verifyPolicyImport(cpu.host.policyHost,{archive,manifestSha256:id,label:"W1"});
    cpu.catalog.publish(archive,receipt,"W1-"+street,id);
    studiesByStreet.set(street,id);
  }
  async function plan(street:string, path:number[]) {
    const studyId=studiesByStreet.get(street)!;
    const reference=z.object({actor:z.number(),lockReference:z.object({sourcePolicySha256:z.string()})})
      .parse(await call("node.inspect",{studyId,path}));
    return experimentPlan.parse({
      studyId,root:[],path,mode:"response",rounds:1,
      rule:{version:experimentVersion,kind:"opponent",policySha256:reference.lockReference.sourcePolicySha256,targetPctPot:.1,
        model:{version:modelVersion,name:"W1 · 主动下注减少",seat:reference.actor,conflict:"reject",overrides:[],
          rules:[{id:"bet",preset:"passive",street,path,action:"bet",filter:"all",method:"frequency",change:-.8,redistribute:"passive"}]},
        scenarios:[0,.25,.50,.75,1].map(scale=>({scale,weight:1})),observe:[...path,1],inspect:{index:4,offset:0}},
    });
  }
  const turn=await plan("turn",[]), river=await plan("river",[]), flop=await plan("flop",[0]);
  await denied("constraint.preview",turn,"INFORMATION_RESTRICTED",false);
  await denied("constraint.preview",{...turn,rule:{...turn.rule,policySha256:"f".repeat(64)}},"LOCK_INVALID");
  const unmatched=structuredClone(turn);
  unmatched.rule.model.rules[0].filter="missed-draw";
  await denied("constraint.preview",unmatched,"LOCK_INVALID");
  const wide=await service.call("constraint.preview",flop,true);
  assert(!wide.ok && wide.code==="RESOURCE_LIMIT" && wide.limitDetail?.stage==="paired-work");
  // One quote compiles the next site page, without transferring consent.
  const browse=await plan("turn",[0]);
  const {path:_turnPath,...streetRule}=browse.rule.model.rules[0];
  browse.rule.model.rules.push({...streetRule,id:"river",street:"river"});
  const firstPage=opponentPreview.parse(await call("constraint.preview",browse));
  assert(!firstPage.pageReused&&firstPage.selection.nodes>24);
  const nextPlan=structuredClone(browse);
  nextPlan.rule.inspect.siteOffset=firstPage.selection.sites.length;
  await denied("constraint.preview",nextPlan,"INFORMATION_RESTRICTED",false);
  const nextPage=opponentPreview.parse(await call("constraint.preview",nextPlan));
  assert.equal(nextPage.pageReused,true);
  assert.equal(nextPage.workerMs,0);
  assert.notEqual(nextPage.intentId,firstPage.intentId);
  assert.notEqual(nextPage.previewId,firstPage.previewId);
  assert.equal(nextPage.constraintSha256,firstPage.constraintSha256);
  assert.equal(nextPage.selection.siteOffset,24);
  const again=opponentPreview.parse(await call("constraint.preview",nextPlan));
  assert.equal(again.previewId,nextPage.previewId);
  assert.notEqual(again.intentId,nextPage.intentId);
  const edited=structuredClone(nextPlan);
  edited.rule.model.rules[1].change=-.45;
  const changed=opponentPreview.parse(await call("constraint.preview",edited));
  assert(!changed.pageReused);
  assert.notEqual(changed.constraintSha256,nextPage.constraintSha256);
  const rPage=opponentJob.parse(await call("experiment.submit",{
    plan:nextPlan,previewId:nextPage.previewId,intentId:nextPage.intentId,requestId:randomUUID(),
  }));
  const computed=(await wait(rPage.jobId,"succeeded")).result!;
  assert.equal(computed.reportSha256,nextPage.reportSha256);
  assert.equal(computed.selection.siteOffset,24);
  assert(computed.workerMs>0);
  const ids: string[]=[];
  const evidence: string[]=[];
  for (const p of [river,turn,{...river,mode:"equilibrium" as const,rounds:128}]) {
    const {plan,previewId,intentId,cost,inspection,reportSha256}=opponentPreview.parse(await call("constraint.preview",p));
    assert(cost.estimatedReaderBytes>0 && inspection && inspection.after[1]<inspection.before[1]);
    const submit={plan,previewId,intentId,requestId:randomUUID()};
    await denied("experiment.submit",{...submit,plan:{...plan,rule:{...plan.rule,targetPctPot:.2}}},"STALE_PREVIEW");
    const {jobId}=opponentJob.parse(await call("experiment.submit",submit));
    const done=await wait(jobId,"succeeded");
    const r=done.result!;
    assert.equal(r.reportSha256,reportSha256);
    assert.equal(r.windowBuilds,1);
    assert.equal(r.risk.payoffsBb.length,5);
    assert.equal(r.hero?.actions[1],"call");
    assert.deepEqual(r.plan,p);
    const {evidenceSha256,...body}=r;
    assert.equal(hash(body),evidenceSha256);
    const drift=structuredClone(body);
    drift.risk.payoffsBb[2][2]+=.05;
    assert.throws(()=>readOpponentReceipt(jobId,{...drift,evidenceSha256:hash(drift)}));
    assert.equal(opponentJob.parse(await call("experiment.submit",submit)).jobId,jobId);
    ids.push(jobId);
    evidence.push(evidenceSha256);
    console.log(JSON.stringify({mode:p.mode,nodes:cost.nodes,work:cost.work,buildMs:r.buildMs,
      scenariosMs:r.scenariosMs,workerMs:r.workerMs,exploit:r.variants.map(v=>v.exploitBb),gap:r.risk.certificate.gapBb}));
  }
  const {plan:q,previewId,intentId}=opponentPreview.parse(await call("constraint.preview",turn));
  const {jobId}=opponentJob.parse(await call("experiment.submit",{plan:q,previewId,intentId,requestId:randomUUID()}));
  await call("job.cancel",{jobId});
  await wait(jobId,"cancelled");
  await service.close();
  service=researchService(studies,()=>allowed,cpu);
  for (const [i,id] of ids.entries()) {
    const job=await wait(id,"succeeded");
    assert.equal(job.result?.evidenceSha256,evidence[i]);
  }
  assert.deepEqual((await wait(jobId,"cancelled")).experiment,turn);
  assert.equal(cpu.catalog.list().entries.length,3);
  for (const [street,id] of studiesByStreet)
    assert.equal(hash(readFileSync(cpu.find(id)!.archive)),hash(readFileSync(join(w1,street,"policy.rls"))));
  allowed=false;
  await denied("job.get",{jobId},"INFORMATION_RESTRICTED");
});
