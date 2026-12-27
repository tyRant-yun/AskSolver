import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  copyFileSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Readable } from "node:stream";
import { test, type TestContext } from "node:test";
import { solvePlan } from "../../contracts/research-solve.ts";
import { archivePublicationIdentity, managedStudies } from "../../runtime/analysis/managed-studies.ts";
import { compactTrial } from "../../runtime/engines/compact-trial.ts";
import { frozenSourceDigest } from "../../runtime/engines/storage-target-binding.ts";
import { authenticateFrozenPolicyPublication, authenticateManagedPolicyPublication, authenticatePolicyImport } from "../../runtime/engines/policy-publication.ts";
import { compactPin } from "../../runtime/go-solver-assets.ts";
import { compileSolve } from "../../runtime/research/model.ts";

const bundle = process.env.TEST_COMPACT_ROOT;
const first = process.env.POLICY_REPAIR_A;
const second = process.env.POLICY_REPAIR_B;
const fixtures = { skip: !(bundle && first && second) && "requires TEST_COMPACT_ROOT and two public <digest>.rls files in POLICY_REPAIR_A/B" };
function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "study-repair-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
function damage(bytes: Buffer) {
  const copy = Buffer.from(bytes);
  copy[16] ^= 1;
  return copy;
}
function message(url: string, bytes: Buffer): IncomingMessage {
  return Object.assign(Readable.from([bytes]), { url, headers: { "content-length": String(bytes.length) } }) as IncomingMessage;
}
function upload(cpu: ReturnType<typeof compactTrial>, key: string, bytes: Buffer) {
  return cpu.request(message("/api/compact/import?name=import&digest=" + key, bytes));
}
function engine(root: string) {
  return compactTrial({ root: bundle!, ...compactPin }, root, undefined, undefined, true);
}

// This is a namespace test only. Actual S3 decoding is exercised below.
test("import conflicts leave the foreign file and the global journal untouched", t => {
  const book = managedStudies(workspace(t));
  const candidate = (key: string) => {
    const id = randomUUID(), file = join(book.library, id + ".rls");
    writeFileSync(file, "good", { flag: "wx" });
    const receipt = {
      mode: "compact", manifestSha256: key, gameId: "c".repeat(64), archiveBytes: 4,
      board: ["2c", "3d", "4h"], nodes: 1, analysisProfile: "fixed-policy-lazy/1",
      publicationOrigin: "policy-import/1", jobId: id,
    };
    return () => book.publishGpu(id, receipt, "test", archivePublicationIdentity(file));
  };
  const key = "a".repeat(64), target = join(book.library, key + ".rls");
  writeFileSync(target, "evil");
  assert.throws(candidate(key), /冲突|原档/);
  assert.equal(readFileSync(target, "utf8"), "evil");
  assert.equal(book.pendingPublication(), undefined);
  book.ensureWritable();
  candidate("b".repeat(64))();
});

test("a replaced library directory cannot receive a previously admitted write", t => {
  const book = managedStudies(workspace(t));
  book.ensureWritable();
  renameSync(book.library, join(book.home, "retained"));
  mkdirSync(book.library);
  assert.throws(() => book.ensureWritable(), /冲突/);
  assert.deepEqual(readdirSync(book.library), []);
  assert(!existsSync(join(book.home, "publication-v2.json")));
});

test("verified product import repairs damaged registered bytes, preserves provenance and permits B", fixtures, async t => {
  const root = workspace(t), cpu = engine(root);
  const a = basename(first!, ".rls"), b = basename(second!, ".rls");
  const original = readFileSync(first!), other = readFileSync(second!);
  assert.notEqual(a, b);
  try {
    await upload(cpu, a, original);
    const book = cpu.catalog, target = book.find(a)!.archive;
    book.manage({ action: "rename", key: a, name: "kept" });
    book.manage({ action: "position", key: a, path: "0.1" });
    const before = book.list().entries[0];
    await assert.rejects(upload(cpu, a, damage(original)), /完整性/);
    assert.deepEqual(readFileSync(target), original);
    const footer = Buffer.from(original);
    footer[footer.length - 1] ^= 1;
    const badCopies = [damage(original), original.subarray(0, original.length >> 1), footer];
    for (const bad of badCopies) {
      writeFileSync(target, bad);
      await upload(cpu, a, original);
      assert.deepEqual(readFileSync(target), original);
      assert.equal(book.pendingPublication(), undefined);
      assert.deepEqual(book.list().entries[0], before);
      const quarantine = join(book.home, "quarantine");
      assert(readdirSync(quarantine).some(name => readFileSync(join(quarantine, name)).equals(bad)));
    }
    await upload(cpu, a, original);
    assert.equal(readdirSync(join(book.home, "quarantine")).length, badCopies.length);
    rmSync(target);
    await upload(cpu, a, original);
    assert.deepEqual(book.list().entries[0], before, "a missing target still has registered provenance");
    await upload(cpu, b, other);
    assert.deepEqual(readFileSync(book.find(b)!.archive), other);
  } finally { await cpu.close(); }
  const reopened = engine(root);
  try {
    const book = reopened.catalog;
    const entry = book.list().entries.find(row => row.receipt.manifestSha256 === a)!;
    assert.equal(entry.title, "kept");
    assert.equal(entry.path, "0.1");
    const result = await book.exportAuthenticated(a, p =>
      authenticateManagedPolicyPublication(reopened.host.policyHost!, p.archive, p.receipt));
    assert.deepEqual(readFileSync(join(result.path, "study.rls")), original);
  } finally { await reopened.close(); }
});

test("explicit recovery of a pre-fix import journal repairs only the previously registered study", fixtures, async t => {
  const root=workspace(t), cpu=engine(root);
  const key=basename(first!, ".rls"), bytes=readFileSync(first!), bad=damage(bytes), id=randomUUID();
  const book=cpu.catalog, file=join(book.library, id+".rls"), journal=join(book.home, "publication-v2.json");
  try {
    await upload(cpu, key, bytes);
    const prior=book.list().entries[0];
    const target=book.find(key)!.archive;
    writeFileSync(target,bad);
    copyFileSync(first!,file);
    const proof=await authenticatePolicyImport(cpu.host.policyHost!,file,key);
    const entry={ format:"asksolver-publication/2", id, receipt:{ ...proof.receipt, jobId:id }, title:"import", identity:proof.identity };
    writeFileSync(journal,JSON.stringify(entry),{flag:"wx"});
    assert.throws(()=>book.ensureWritable(),/恢复/);
    const recover=()=>cpu.request(message("/api/compact",Buffer.from(JSON.stringify({
      action:"recover-publication", id, manifestSha256:key,
    }))));
    await recover();
    assert.deepEqual(book.list().entries[0],prior);
    assert.deepEqual(readFileSync(target),bytes);
    const quarantine=join(book.home,"quarantine");
    assert.deepEqual(readFileSync(join(quarantine,readdirSync(quarantine)[0])),bad);
    assert(!existsSync(journal));
    book.ensureWritable();
  } finally { await cpu.close(); }
});

test("reimport refuses trash, a different archive, dangling links and hard-link aliases before journaling", fixtures, async t => {
  const root = workspace(t), cpu = engine(root);
  const a = basename(first!, ".rls"), b = basename(second!, ".rls");
  const bytes = readFileSync(first!), other = readFileSync(second!);
  try {
    await upload(cpu, a, bytes);
    const book = cpu.catalog, target = book.find(a)!.archive, outside = join(root, "outside.rls");
    book.manage({ action: "trash", key: a });
    await assert.rejects(upload(cpu, a, bytes), /回收站/);
    assert.equal(book.list().entries[0].trash, true);
    book.manage({ action: "restore", key: a });
    const concurrent = managedStudies(root);
    concurrent.manage({ action: "trash", key: a });
    await assert.rejects(upload(cpu, a, bytes), /冲突|原档/);
    assert.equal(managedStudies(root).list().entries[0].trash, true);
    assert.equal(book.pendingPublication(), undefined);
    concurrent.manage({ action: "restore", key: a });
    for (const foreign of [other, Buffer.alloc(bytes.length, 0x51)]) {
      writeFileSync(target, foreign);
      await assert.rejects(upload(cpu, a, bytes), /冲突|原档/);
      assert.deepEqual(readFileSync(target), foreign);
      assert.equal(book.pendingPublication(), undefined);
    }
    rmSync(target);
    symlinkSync(outside, target, "file");
    await assert.rejects(upload(cpu, a, bytes));
    assert(lstatSync(target).isSymbolicLink());
    assert(!existsSync(outside));
    assert.equal(book.pendingPublication(), undefined);
    rmSync(target);
    writeFileSync(outside, damage(bytes));
    linkSync(outside, target);
    await assert.rejects(upload(cpu, a, bytes), /冲突|原档/);
    assert.equal(lstatSync(target).nlink, 2);
    assert.deepEqual(readFileSync(outside), damage(bytes));
    assert.equal(book.pendingPublication(), undefined);
    await upload(cpu, b, other);
    assert.deepEqual(readFileSync(book.find(b)!.archive), other);
  } finally { await cpu.close(); }
});

for (const stop of ["after-archive", "after-repair-unlink"] as const)
test("repair interrupted " + stop + " reauthenticates and preserves old and foreign bytes", fixtures, async t => {
  const root = workspace(t), cpu = engine(root);
  const a = basename(first!, ".rls"), bytes = readFileSync(first!);
  try {
    await upload(cpu, a, bytes);
    const host = cpu.host.policyHost!, target = cpu.catalog.find(a)!.archive;
    const bad = damage(bytes);
    writeFileSync(target, bad);
    const old = archivePublicationIdentity(target);
    const book = managedStudies(root, { checkpoint(phase) {
      if (phase === stop) throw Error("interrupted repair");
    } });
    const id = randomUUID(), file = join(book.library, id + ".rls");
    copyFileSync(first!, file);
    const proof = await authenticatePolicyImport(host, file, a);
    const saved = () => book.publishGpu(id, { ...proof.receipt, jobId: id }, "test", proof.identity);
    assert.throws(saved, /interrupted repair/);
    const resumed = managedStudies(root);
    assert.throws(() => resumed.find(a), /待认证/);
    await assert.rejects(resumed.recoverAuthenticatedPublication(async () => { throw Error("auth failed"); }), /auth failed/);
    assert(existsSync(file));
    const dir = join(book.home, "quarantine");
    const preserved = join(dir, readdirSync(dir)[0]);
    assert.deepEqual(archivePublicationIdentity(preserved), old);
    assert.deepEqual(readFileSync(preserved), bad);
    if (existsSync(target)) rmSync(target);
    writeFileSync(target, "foreign", { flag: "wx" });
    const recover = () => resumed.recoverAuthenticatedPublication(p =>
      authenticateManagedPolicyPublication(host, p.archive, p.receipt));
    await assert.rejects(recover());
    assert.equal(readFileSync(target, "utf8"), "foreign");
    assert(existsSync(file));
    rmSync(target);
    assert.equal((await recover())?.manifestSha256, a);
    assert.deepEqual(readFileSync(target), bytes);
    assert.deepEqual(readFileSync(preserved), bad);
    assert(!resumed.pendingPublication());
  } finally { await cpu.close(); }
});

test("CPU resume acknowledges only an authenticated, live frozen target", {
  skip: !bundle && "requires the pinned TEST_COMPACT_ROOT",
}, async t => {
  const root = workspace(t), cpu = engine(root), jobId = randomUUID();
  const options = {
    name: "合成河牌", mode: "compact", bits: 32, threads: 1, rounds: 4, audit: false,
    targetIntent: { profile: "policy-lossless-1", audit: "writer-and-index", qualityAudit: false },
  } as const;
  const plan = solvePlan.parse({
    ...options, kind: "solve", board: ["Ac", "9h", "7d", "4s", "2c"],
    ranges: { kind: "explicit", oop: "AA:37.125,QhQd:50.125", ip: "KK,QhJs:40.25,9h9c:30" },
    potBb: 10, stackBb: 30, maxSeconds: 20, targetPctPot: 0,
    streets: [{ oopBetsPct: [25], ipBetsPct: [50], raiseCap: 1, raises: ["2.5x"] }],
  });
  const candidate = join(cpu.catalog.library, jobId + ".rls");
  let receipt: Record<string, unknown> | undefined;
  const source = join(root, "source.rls");
  try {
    const stopped = await cpu.research(
      { ...options, frame: compileSolve(plan).frame, ms: 20000, target: 0 },
      new AbortController().signal, { jobId, verify(raw) {
        receipt = raw as Record<string, unknown>;
        copyFileSync(candidate, source);
        throw Error("stop before cleanup");
      } },
    );
    assert.equal(stopped.message, "stop before cleanup");
    assert(receipt);
    copyFileSync(source, candidate);
    const verified = await authenticateFrozenPolicyPublication(cpu.host.policyHost!, candidate, receipt, true);
    // Simulate a crash after committing the actual archive but before marking the frozen source.
    cpu.catalog.publishGpu(jobId, { ...receipt, jobId }, "native", verified);
  } finally { await cpu.close(); }
  const next = engine(root), key = String(receipt.manifestSha256);
  try {
    const target = next.catalog.find(key)!.archive, original = readFileSync(source);
    const request = (action: string) => next.request(message("/api/compact",
      Buffer.from(JSON.stringify({ action, id: jobId }))));
    const resume = () => request("resume-frozen");
    const folder=join(next.catalog.home,"frozen-sources");
    const record=JSON.parse(readFileSync(join(folder,jobId+".json"),"utf8"));
    const outdated=randomUUID(),invalid=randomUUID(),mismatch=randomUUID();
    const wrong={...record.source.receipt,sourceCommit:"d".repeat(40)};
    writeFileSync(join(folder,outdated+".json"),JSON.stringify({...record,id:outdated,
      source:{...record.source,receipt:wrong,receiptSha256:frozenSourceDigest(wrong)}}));
    writeFileSync(join(folder,invalid+".json"),"{");
    writeFileSync(join(folder,mismatch+".json"),JSON.stringify({...record,id:mismatch,
      request:{...record.request,frame:record.request.frame.replace("Ac","Ad")}}));
    writeFileSync(join(folder,"unrelated.json"),"{}");
    const retained = await request("frozen-sources");
    assert(Array.isArray(retained));
    assert.equal(retained.length,4);
    const reasons=retained.filter(r=>r.kind==="unavailable");
    assert.deepEqual(new Set(reasons),new Set([invalid,mismatch,outdated].map(id=>({
      id,kind:"unavailable",reason:id===outdated?"source-version":"invalid-record"
    }))));
    for(const id of [invalid,mismatch,outdated])await assert.rejects(next.request(message("/api/compact",
      Buffer.from(JSON.stringify({action:"resume-frozen",id})))));
    next.catalog.manage({ key, action: "trash" });
    await assert.rejects(resume(), /回收站/);
    assert.deepEqual(await request("frozen-sources"), retained);
    next.catalog.manage({ key, action: "restore" });
    const other = managedStudies(root);
    other.manage({ key, action: "trash" });
    await assert.rejects(resume(), /回收站|冲突/);
    assert.deepEqual(await request("frozen-sources"), retained);
    other.manage({ key, action: "restore" });
    writeFileSync(target, damage(original));
    await assert.rejects(resume(), /校验/);
    assert.deepEqual(await request("frozen-sources"), retained);
    assert.deepEqual(readFileSync(target), damage(original));
    await upload(next, key, original);
    assert.deepEqual(next.catalog.list().entries[0].receipt, { ...receipt, jobId });
    await assert.rejects(resume(), /CPU_FROZEN_ALREADY_PUBLISHED/);
    assert.match(JSON.stringify(await request("frozen-sources")), /"cleanupPending":true/);
  } finally { await next.close(); }
});
