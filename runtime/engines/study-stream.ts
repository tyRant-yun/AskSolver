import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { studyDigest } from "../../contracts/solver/offline-study.ts";
import { StudyReader } from "./offline-study-reader.ts";
import { type StudyHost, verifySources } from "./resident-evaluation.ts";
import { readStudyEvBreakdown, readStudyRangeAttribution } from "./study-range-attribution.ts";

function stamp(file: string) {
  const s = lstatSync(file, { bigint: true });
  if (!s.isFile()) throw Error("Study file required");
  return [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join("/");
}

// The index is authenticated by the S2 reader. Never keep an interpreter
// and its block cache alive for every unopened study in a library.
export class StudyStream {
  private stamp: string;
  private reader?: StudyReader;
  private tail = Promise.resolve();
  private timer?: ReturnType<typeof setTimeout>;
  private closed = false;
  private projecting = false;
  constructor(
    private host: StudyHost & { compact?: true },
    readonly entry: StudyReader["entry"],
    private readonly deadlineMs?:number,
  ) {
    this.stamp = stamp(entry.archive);
  }
  available() {
    try {
      return !this.closed && stamp(this.entry.archive) === this.stamp;
    } catch {
      return false;
    }
  }
  private async project<T>(
    read: (host: StudyHost & { compact?: true }, entry: StudyReader["entry"]) => Promise<T>,
  ) {
    if (this.projecting || !this.available()) throw Error("Range attribution unavailable");
    this.projecting = true;
    try {
      const result = await read(this.host, this.entry);
      if (!this.available()) throw Error("Study changed");
      return result;
    } finally {
      this.projecting = false;
    }
  }
  rangeAttribution(path: (string | number)[], seat: 0 | 1, signal?: AbortSignal) {
    return this.project((host, entry) =>
      readStudyRangeAttribution(host, entry, path, seat, signal));
  }
  evBreakdown(path: (string | number)[], seat: 0 | 1, signal?: AbortSignal) {
    return this.project((host, entry) =>
      readStudyEvBreakdown(host, entry, path, seat, signal));
  }
  chanceMenu(path: (string|number)[]) {
    const snapshot = [...path];
    return this.read(reader => reader.chanceMenu(snapshot));
  }
  request<T>(schema: z.ZodType<T>, q: Parameters<StudyReader["request"]>[1]) {
    return this.read(reader => reader.request(schema,q));
  }
  private read<T>(read: (reader: StudyReader)=>Promise<T>) {
    const result = this.tail.then(async () => {
      clearTimeout(this.timer);
      if (!this.available()) throw Error("Study unavailable");
      if (!this.reader) {
        if (!this.host.compact) await verifySources(this.host.evaluationRoot);
        if (!this.available()) throw Error("Study unavailable");
        this.reader = new StudyReader(this.host, this.entry,this.deadlineMs);
        await this.reader.start();
      }
      const value = await read(this.reader);
      if (!this.available()) throw Error("Study changed");
      this.timer = setTimeout(() => void this.release(), 20000);
      this.timer.unref();
      return value;
    });
    this.tail = result.then(
      () => {},
      () => this.release(),
    );
    return result;
  }
  async release() {
    clearTimeout(this.timer);
    const r = this.reader;
    this.reader = undefined;
    await r?.close();
  }
  async close() {
    this.closed = true;
    await this.release();
  }
}

function json(path: string) {
  const s = lstatSync(path);
  if (!s.isFile() || s.size > 1024 * 1024) throw Error("Invalid receipt");
  return JSON.parse(readFileSync(path, "utf8"));
}
export function residentStudyFiles(dir: string) {
  const policy = z
    .object({
      manifestSha256: studyDigest,
      inputSha256: studyDigest,
      algorithm: z.string(),
      publicNodes: z.number().int().positive(),
      gpu: z.object({ rounds: z.number().int().nonnegative() }),
    })
    .parse(json(join(dir, "receipt.json")));
  const receipt = z
    .object({
      manifestSha256: studyDigest,
      sourceManifestSha256: studyDigest,
      gameId: studyDigest,
      nodes: z.number().int(),
      archiveBytes: z.number().int(),
    })
    .parse(json(join(dir, "values.json")));
  const archive = join(dir, "values.rls");
  if (
    receipt.nodes !== policy.publicNodes ||
    receipt.sourceManifestSha256 !== policy.manifestSha256 ||
    lstatSync(archive).size !== receipt.archiveBytes
  )
    throw Error("Wrong GPU study receipt");
  return { policy, receipt, archive };
}
