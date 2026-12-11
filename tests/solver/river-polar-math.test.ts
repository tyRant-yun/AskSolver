import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { test } from "node:test";
import { AnalysisService } from "../../runtime/service.ts";
import { DiskStore } from "../../runtime/store.ts";
import type { RealCase, RealJob, RealSpec } from "../../src/modules/analysis/real-domain.ts";

type Page = {
  node: { actor: number | null; actions: string[]; potBb: number };
  items: { hand: string; conditionalProbability: number; equity: number;
    evBb: number; allocation: number[] | null; actionEvBb: number[] | null }[];
};
const suits = "shdc";
const pair = (rank: string) => Object.fromEntries(
  [...suits].flatMap((a, i) =>
    [...suits.slice(i + 1)].map(b => [rank + a + rank + b, 10_000]),
  ),
);
const act = (index: number) => ({ kind: "action" as const, index });
const bounds = (actual: number, expected: number, error: number) =>
  assert.ok(Math.abs(actual - expected) <= error, `${actual} outside ${expected} ± ${error}`);
const mean = (page: Page, f: (row: Page["items"][number]) => number, hand?: string) => {
  const rows = page.items.filter(row => !hand || row.hand === hand);
  const sum = rows.reduce((n,row)=>n+row.conditionalProbability,0);
  assert.ok(sum > 0);
  return rows.reduce((n,row)=>n+f(row)*row.conditionalProbability,0)/sum;
};

test("polar HU river agrees with closed-form frequencies, pot odds and EV", { timeout: 30_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "riverline-polar-math-"));
  const service = new AnalysisService(new DiskStore(directory, "local"));
  const query = async <T>(tool: string, input: Record<string, unknown>) => {
    const r = await service.executeAsync(tool, {
      workspaceId: "local",
      requestId: crypto.randomUUID(),
      expectedRevision: service.state.revision,
      ...input,
    });
    assert.ok(r.ok, JSON.stringify(r));
    return r.data as T;
  };
  try {
    const empty = { bet:"", raise:"" };
    const situation = await query<RealCase>("real_case_create", {
      name:"Synthetic polar river equilibrium",
      board:["8h","7d","3c","6d","6s"],
      pot:500, stack:9750, betPercent:"50",
      ranges:[pair("K"),{...pair("A"),...pair("Q")}],
      turn:{kind:"hu-compressed-postflop/9",streetMenus:{
        flop:[empty,empty], turn:[empty,empty],
        river:[{bet:"",raise:"@1:"},{bet:"25%,33%,50%,75%,100%,120%",raise:"@1:2.5x"}],
      }},
    });
    const spec = await query<RealSpec>("real_spec_create", {
      caseId:situation.ref.id, maxIterations:10_000, maxSeconds:8,
    });
    let job = await query<RealJob>("real_analysis_start",{specId:spec.ref.id});
    while (!["completed","failed","cancelled","interrupted"].includes(job.status)) {
      await sleep(20);
      job = await query<RealJob>("real_analysis_get",{jobId:job.ref.id});
    }
    assert.equal(job.status,"completed",job.error);
    const read = (path: ReturnType<typeof act>[], player: 0|1) =>
      query<Page>("real_turn_solution_query",{solutionId:job.result!.id,path,player,limit:60,inRangeOnly:true});
    const oop=await read([],0);
    assert.deepEqual(oop.node.actions,["Check"]);
    const ip=await read([act(0)],1);
    assert.equal(ip.node.actor,1);
    assert.equal(ip.node.potBb,5);
    assert.deepEqual(ip.node.actions,["Check","Bet(125)","Bet(165)","Bet(250)","Bet(375)","Bet(500)","Bet(600)"]);
    const biggest = 6;
    const probability = (i:number) => (r:Page["items"][number]) => {
      assert.ok(r.allocation);
      return r.allocation[i];
    };
    for (let i=1;i<biggest;i++) bounds(mean(ip,probability(i)),0,0.004);
    bounds(mean(ip,probability(biggest),"AA"),1,0.004);
    bounds(mean(ip,probability(biggest),"QQ"),6/11,0.01);
    bounds(mean(ip,probability(biggest)),17/22,0.007);
    bounds(mean(ip,row=>row.evBb),85/22,0.01);
    bounds(mean(oop,row=>row.evBb),25/22,0.01);
    const response=await read([act(0),act(biggest)],0);
    assert.equal(response.node.actor,0);
    assert.deepEqual(response.node.actions,["Fold","Call"]);
    bounds(mean(response,probability(1)),5/11,0.01);
    bounds(mean(response,row=>row.equity),6/17,0.01);
    bounds(mean(response,row=>row.actionEvBb![1]),0,0.045);
  } finally {
    service.close();
    assert.equal(resolve(dirname(directory)),resolve(tmpdir()));
    assert.ok(basename(directory).startsWith("riverline-polar-math-"));
    rmSync(directory,{recursive:true,force:true});
  }
});
