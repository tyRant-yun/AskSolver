import test from "node:test";
import assert from "node:assert/strict";
import { validate, loadAudit, livePinEvidence } from "../../scripts/check-capability-ledger.mjs";

test("declared capability claims match the product contracts, worker pins and research ledger", () => {
  const audit=loadAudit();
  assert.deepEqual(validate(audit), {capabilities:audit.registry.capabilities.length,assets:audit.ledger.entries.length});
});

test("a Core change cannot silently advance prior Product verification or conflate Study and CPU", () => {
  const input=loadAudit(), p=livePinEvidence();
  for (const key of ["resident","cpu","residentRuntime","cpuGame","residentGame","legacyResident","studySource","studyRuntime"]) {
    assert.throws(()=>validate(input,{...p,[key]:"f".repeat(40)}),/pin|source|rules/);
  }
  input.registry.sharedStudyUses="cpu";
  assert.throws(()=>validate(input),/Study/);
});
test("promotion requires a concrete contract and regression, release requires a tag, not just a merged PR", () => {
  const input=loadAudit(), r=input.registry.capabilities.find(x=>x.state==="unsupported");
  r.state="integrated"; assert.throws(()=>validate(input),/positive product claim/);
  const claim=input.registry.capabilities.find(x=>x.acceptance);
  r.state="unsupported"; claim.acceptance.anchor="removed-test-anchor";
  assert.throws(()=>validate(input),/named acceptance test/);
  claim.acceptance.anchor="test"; claim.state="released"; delete claim.release;
  assert.throws(()=>validate(input),/release claim needs/);
});
test("stale, duplicate and unlocatable evidence fails closed",()=>{
  for(const [change,pattern] of [
    [a=>a.registry.capabilities.push(a.registry.capabilities[0]),/duplicate ID/],
    [a=>a.registry.capabilities[0].evidence=["https://github.com/tyRant-yun/AskSolver/blob/main/generic"],/immutable source evidence/],
    [a=>a.registry.capabilities[0].contracts=["absent-contract.ts"],/missing product contract/],
    [a=>a.registry.capabilities[0].requiredTests=[],/must not be empty/],
    [a=>a.ledger.entries[0].checkpoints[0].commit="main",/full commit/],
    [a=>a.ledger.entries[0].checkpoints[0].path="../.git/index",/full commit/],
    [a=>a.ledger.entries[0].next="",/missing next/],
  ]){ const a=loadAudit();change(a);assert.throws(()=>validate(a),pattern); }
});


test("reviewed Study source digest cannot be silently swapped or mistaken for a Core commit",()=>{
  const input=loadAudit();
  for(const field of ["reviewed","coreCommit"]) {
    const a=structuredClone(input);
    a.registry.reviewedStudy[field]="b".repeat(field==="reviewed"?64:40);
    assert.throws(()=>validate(a),/Study source pin drift/);
  }
  const a=structuredClone(input);delete a.registry.reviewedStudy;
  assert.throws(()=>validate(a),/Study source authority/);
});

test("frozen valued storage host evidence does not imply staged native Product delivery",()=>{
  const {registry}=loadAudit();
  for(const id of ["gpu.archive.exports","cpu.archive.frozen-targets"]){
    const row=registry.capabilities.find(r=>r.id===id);
    assert.equal(row.state,"research");
    assert.ok(!row.acceptance && !row.release);
    assert.ok(row.gap.includes("host") && row.gap.includes("Windows"));
  }
});

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { loadRecoveries, validateRecoveries, verifyRecoveryArtifacts } from "../../scripts/check-research-recoveries.mjs";
test("recoverable checkpoints have unique bounded files, actual origins and explicit nonreleased status",()=>{
 const data=loadRecoveries();
 assert.deepEqual(validateRecoveries(data),{transfers:7,artifacts:8});
 for(const change of [
  x=>x.entries[0].artifacts[0].file="../outside.bundle",
  x=>x.entries[0].artifacts[0].sha256="bad",
  x=>x.entries[0].artifacts[0].base="main",
  x=>x.entries[0].artifacts[0].head="main",
  x=>x.entries[1].artifacts[0].file=x.entries[0].artifacts[0].file,
  x=>x.entries[0].disposition="released",
  x=>x.entries[0].next="",
 ]){const bad=structuredClone(data);change(bad);assert.throws(()=>validateRecoveries(bad));}
});
test("optional archive evidence rejects altered bytes, missing file, and never marks release acceptance",t=>{
 const folder=mkdtempSync(join(tmpdir(),"ask-evidence-"));
 t.after(()=>rmSync(folder,{recursive:true,force:true}));
 const file="fixture.tar.gz",content=Buffer.from("content"),sha256=createHash("sha256").update(content).digest("hex");
 // The synthetic archive belongs to this checkout. CI may have no earlier history.
 const base=execFileSync("git",["rev-parse","--verify","HEAD^{commit}"],{cwd:import.meta.dirname,encoding:"utf8"}).trim();
 const data={schema:"asksolver-research-recoveries/1",entries:[{id:"test.fixture",repository:"AskSolver",disposition:"prototype",owner:"Test",basis:"Synthetic bytes only",next:"Do not ship",artifacts:[{kind:"archive",file,bytes:content.length,sha256,base}]}]};
 assert.throws(()=>verifyRecoveryArtifacts(data,folder));
 writeFileSync(join(folder,file),content);
 const missing=structuredClone(data);
 missing.entries[0].artifacts[0].base="0".repeat(40);
 assert.throws(()=>verifyRecoveryArtifacts(missing,folder),/cat-file|missing exact recovery base/);
 const r=verifyRecoveryArtifacts(data,folder);
 assert.equal(r.results[0].verified,"archive-bytes-only");assert.equal(r.productAcceptance,false);
 writeFileSync(join(folder,file),"changed");
 assert.throws(()=>verifyRecoveryArtifacts(data,folder),/digest|size/);
});
