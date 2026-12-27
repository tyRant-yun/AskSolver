import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { Duplex } from "node:stream";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileSolve } from "../../runtime/research/model.ts";
import { solvePlan } from "../../contracts/research-solve.ts";
import { DesktopPlatform } from "../../runtime/desktop-platform.ts";
import { compactTrial } from "../../runtime/engines/compact-trial.ts";
import { compactPin } from "../../runtime/go-solver-assets.ts";

const root = process.env.TEST_COMPACT_ROOT;
test(
  "the bundled CPU worker stops before training if a fresh desktop grant cannot cover its actual plan",
  {
    skip: !root && "requires the reviewed compact worker",
  },
  async (t) => {
    assert(root);
    const directory = mkdtempSync(join(tmpdir(), "预算-"));
    const p = new DesktopPlatform();
    let memory = 64 * 2 ** 20,
      disk = 2 ** 30;
    const received: string[] = [];
    const wire = new Duplex({
      read() {},
      write(b, _encoding, done) {
        const r = JSON.parse(b);
        received.push(r.op);
        if (r.op === "submit") {
          assert.equal(r.kind, "cpu");
          assert.equal(r.budget.claimDisk, true);
          this.push(
            JSON.stringify({
              action: "start",
              id: r.id,
              grant: { memoryBytes: memory, diskBytes: disk, cpuThreads: 1 },
            }) + "\n",
          );
        }
        done();
      },
    });
    assert(p.attach(wire));
    const cpu = compactTrial(
      { root, ...compactPin },
      directory,
      undefined,
      undefined,
      true,
      p,
    );
    t.after(async () => {
      await cpu.close();
      p.close();
      rmSync(directory, { recursive: true, force: true });
    });
    const input = {
      name: "合成 CPU",
      mode: "compact",
      bits: 32,
      threads: 1,
      rounds: 4,
      audit: false,
      targetIntent: {
        profile: "policy-lossless-1",
        audit: "writer-and-index",
        qualityAudit: false,
      },
    } as const;
    const plan = solvePlan.parse({
      ...input,
      kind: "solve",
      board: ["Ac", "9h", "7d", "4s", "2c"],
      ranges: {
        kind: "explicit",
        oop: "AA:37.125,QhQd:50.125",
        ip: "KK,QhJs:40.25,9h9c:30",
      },
      potBb: 10,
      stackBb: 30,
      maxSeconds: 20,
      targetPctPot: 0,
      streets: [
        { oopBetsPct: [25], ipBetsPct: [50], raiseCap: 1, raises: ["2.5x"] },
      ],
    });
    const request = {
      ...input,
      frame: compileSolve(plan).frame,
      ms: 20000,
      target: 0,
    };

    const signal = new AbortController().signal;
    const preview = await cpu.research(request, signal);
    assert.equal(preview.stage, "planned");
    assert.deepEqual((preview.plan as { blocked: string[] }).blocked, [
      "memory",
    ]);
    const failed = await cpu.research(request, signal, {
      jobId: randomUUID(),
      verify() {
        throw Error("unexpected publication");
      },
    });
    assert.equal(failed.stage, "failed");
    assert.match(
      failed.message ?? "",
      /^RESOURCE_LIMIT ceiling [0-9]+ 67108864$/,
    );
    assert.equal(failed.recovery, undefined);
    assert.deepEqual(received, [
      "submit",
      "track",
      "finish",
      "submit",
      "track",
      "finish",
    ]);
    disk = 64 * 1024;
    memory = 2 ** 30;
    const lowDisk = await cpu.research(request, signal);
    assert.equal(lowDisk.stage, "planned");
    assert((lowDisk.plan as { blocked: string[] }).blocked.includes("disk"));
    assert.deepEqual(readdirSync(join(directory, "research", "library")), []);
  },
);
test(
  "a foreign, changed, linked or expanded preflight directory is never adopted",
  {
    skip: !root && "requires the reviewed compact worker",
  },
  (t) => {
    assert(root);
    const dir = mkdtempSync(join(tmpdir(), "预检保护-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const script = `
import hashlib, os, runpy, sys
from pathlib import Path
retire=runpy.run_path(sys.argv[1])["retire_refused_plan"]
work=Path(sys.argv[2])
expected=hashlib.sha256(b"private preview").hexdigest()
for why in ("foreign","extra","swapped","link","source","valid"):
    folder=work/(".cpu-frozen-"+why)
    plan=folder/"plan"
    plan.mkdir(parents=True)
    file=plan/"topology.tsv"
    file.write_bytes(b"private preview" if why!="swapped" else b"other")
    if why=="extra": (plan/"other").write_bytes(b"unknown")
    if why=="source": (folder/"policy.f32").write_bytes(b"source")
    if why=="link": os.link(file,work/"independent")
    output=work/((why if why!="foreign" else "not-ours")+".rls")
    retire(folder,output,expected)
    if why=="valid": assert not folder.exists()
    else: assert file.is_file()
`;
    execFileSync(
      join(root, "compact", "python", "python.exe"),
      [
        "-I",
        "-B",
        "-X",
        "utf8",
        "-c",
        script,
        join(root, "compact-entry.py"),
        dir,
      ],
      { windowsHide: true },
    );
  },
);
