import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  renameSync,
  lstatSync,
  rmSync,
  copyFileSync,
  constants,
  openSync,
  readSync,
  closeSync,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { studyDigest } from "../../contracts/solver/offline-study.ts";
import { workbenchQuality } from "../../contracts/study-quality.ts";
export const M = 1024 * 1024,
  cap = 50 * 1024 * M;
export const name = z.string().trim().min(1).max(100);
const receiptSchema = z
  .object({
    archiveBytes: z.number().int().positive(),
    mode: z.enum(["compact", "standard", "full", "s2", "s1"]),
    manifestSha256: studyDigest,
    gameId: studyDigest,
    board: z.array(z.string()),
    nodes: z.number().int().positive(),
  })
  .passthrough();
const fail = (message: string): never => {
  throw Error(message);
};
export function json(file: string) {
  return JSON.parse(readFileSync(file, "utf8"));
}
export function write(file: string, obj: unknown) {
  const tmp = file + "." + randomUUID() + ".tmp";
  try {
    writeFileSync(tmp, JSON.stringify(obj), { flag: "wx" });
    renameSync(tmp, file);
  } finally {
    rmSync(tmp, { force: true });
  }
}
export function folder(path: string) {
  mkdirSync(path, { recursive: true });
  if (!lstatSync(path).isDirectory()) fail("研究目录无效");
  return path;
}
export function regular(path: string) {
  const s = lstatSync(path);
  if (!s.isFile()) fail("研究文件无效");
  return s.size;
}

// Same-job writer proof is bound to the immutable filesystem object. Rename
// preserves identity/mtime; ctime can legitimately change during rename.
const publicationIdentity = z.strictObject({dev:z.string(),ino:z.string(),size:z.string(),mtimeNs:z.string()});
export type PublicationIdentity=z.infer<typeof publicationIdentity>;
export function archivePublicationIdentity(path:string):PublicationIdentity {
  const st=lstatSync(path,{bigint:true});
  if(!st.isFile())throw Error("Archive publication source is not a regular file");
  return {dev:String(st.dev),ino:String(st.ino),size:String(st.size),mtimeNs:String(st.mtimeNs)};
}
function samePublicationIdentity(path:string,expected:PublicationIdentity){
  return JSON.stringify(archivePublicationIdentity(path))===JSON.stringify(expected);
}
// Retained CPU sources count against the library quota.
export function managedLibraryBytes(library:string){
  function frozen(path:string,depth:number):number{
    let total=0;
    for(const child of readdirSync(path,{withFileTypes:true})){
      const name=join(path,child.name);
      if(child.isFile())total+=regular(name);
      else if(child.isDirectory()&&depth===0&&child.name==="plan")total+=frozen(name,1);
      else throw Error("Unexpected frozen policy directory entry");
    }
    return total;
  }
  return readdirSync(library,{withFileTypes:true}).reduce((sum,entry)=>{
    const path=join(library,entry.name);
    if(entry.isFile())return sum+regular(path);
    if(entry.isDirectory()&&/^\.cpu-frozen-[A-Za-z0-9_-]{1,80}$/.test(entry.name))return sum+frozen(path,0);
    throw Error("Unexpected managed library entry");
  },0);
}
// Both files share the claimed manifest. The incoming file was authenticated
// by the worker before publication. A size match alone does not authenticate
// the existing copy; compare in bounded chunks only on duplicate import.
function sameBytes(a: string, b: string, size: number) {
  if (a === b) return true;
  if (regular(a) !== size || regular(b) !== size) return false;
  const left = openSync(a, "r");
  try {
    const right = openSync(b, "r");
    try {
      const x = Buffer.allocUnsafe(1024 * 1024), y = Buffer.allocUnsafe(x.length);
      for (let offset = 0; offset < size;) {
        const count = Math.min(x.length, size - offset);
        if (readSync(left, x, 0, count, offset) !== count ||
            readSync(right, y, 0, count, offset) !== count ||
            !x.subarray(0, count).equals(y.subarray(0, count))) return false;
        offset += count;
      }
      return true;
    } finally { closeSync(right); }
  } finally { closeSync(left); }
}

export function managedStudies(data: string) {
  const home = folder(join(data, "research")),
    library = folder(join(home, "library"));
  const workspace = folder(join(home, "workspace"));
  const catalog = join(home, "catalog.json"),
    exportsDir = folder(join(home, "exports"));
  type Entry = {
    title: string;
    created: string;
    trash?: boolean;
    receipt: z.infer<typeof receiptSchema>;
  };
  const records = new Map<string, Entry>();
  if (existsSync(catalog)) {
    const rows = z
      .array(
        z.object({
          title: name,
          created: z.string(),
          trash: z.boolean().optional(),
          receipt: receiptSchema,
        }),
      )
      .parse(json(catalog));
    for (const row of rows) records.set(row.receipt.manifestSha256, row);
  }
  let revision = randomUUID();
  const persist = () => {
    write(catalog, [...records.values()]);
    revision = randomUUID();
  };
  const file = (id: string) => join(library, studyDigest.parse(id) + ".rls");
  const status = (r: Entry) => {
    try {
      return regular(file(r.receipt.manifestSha256)) === r.receipt.archiveBytes;
    } catch {
      return false;
    }
  };
  const bookmark = (key: string) =>
    join(workspace, studyDigest.parse(key) + ".json");
  const position = (key: string) => {
    try {
      return z
        .string()
        .regex(/^\d+(\.\d+){0,95}$/)
        .parse(json(bookmark(key)).path);
    } catch {
      return "";
    }
  };
  const list = () => ({
    revision,
    home,
    cap,
    entries: [...records.values()]
      .map((r) => ({
        ...r,
        path: position(r.receipt.manifestSha256),
        available: status(r),
      }))
      .reverse(),
  });
  function publish(
    temp: string,
    raw: unknown,
    title: string,
    expected?: string,
  ) {
    const receipt = receiptSchema.parse(raw),
      key = receipt.manifestSha256;
    if (expected && key !== expected) fail("研究摘要不匹配");
    if (regular(temp) !== receipt.archiveBytes) fail("档案大小不符");
    const before = records.get(key);
    const target = file(key);
    if (before && status(before) && sameBytes(target, temp, receipt.archiveBytes)) {
      if (before.trash) {
        records.set(key, { ...before, trash: false });
        try {
          persist();
        } catch (e) {
          records.set(key, before);
          throw e;
        }
      }
    } else {
      // Preserve a damaged known copy, including same-length corruption.
      // Never overwrite an unregistered file just because its name matches.
      let quarantined: string | undefined;
      if (existsSync(target)) {
        if (!before) fail("档案已存在，请先检查原档");
        regular(target);
        quarantined = join(folder(join(home, "quarantine")), key + "-" + randomUUID() + ".rls");
        renameSync(target, quarantined);
      }
      let moved = false;
      try {
        renameSync(temp, target);
        moved = true;
        records.set(key, before
          ? { ...before, trash: false, receipt }
          : { title, created: new Date().toISOString(), receipt });
        persist();
      } catch (error) {
        if (before) records.set(key, before);
        else records.delete(key);
        if (moved) renameSync(target, temp);
        if (quarantined && !existsSync(target)) renameSync(quarantined, target);
        throw error;
      }
    }
    return receipt;
  }
  // A verified Full file may outlive the process between rename and catalog
  // replacement. Only resume the publication recorded by this library.
  const pending = join(home, "gpu-publish.json");
  const journal = z.object({
    id: z.string().uuid(),
    receipt: receiptSchema,
    title: name,
    identity:publicationIdentity.optional(),
  });
  function resumePublication() {
    const row = journal.parse(json(pending));
    const key = row.receipt.manifestSha256;
    const temp = join(library, row.id + ".rls");
    const target = file(key);
    if (existsSync(temp)) {
      if(row.identity&&!samePublicationIdentity(temp,row.identity))fail("研究档已变化，需重新校验");
      publish(temp, row.receipt, row.title, key);
      rmSync(temp, { force: true });
    } else {
      // The catalog can contain an old row even when the corresponding file
      // is missing. Do not discard the only recovery record in that case.
      if (regular(target) !== row.receipt.archiveBytes || (row.identity&&!samePublicationIdentity(target,row.identity))) fail("研究档恢复失败");
      const before = records.get(key);
      if (before && before.receipt.archiveBytes !== row.receipt.archiveBytes) fail("研究档恢复失败");
      if (!before) {
        records.set(key, {
          title: row.title,
          created: new Date().toISOString(),
          receipt: row.receipt,
        });
        try {
          persist();
        } catch (error) {
          records.delete(key);
          throw error;
        }
      }
    }
    rmSync(pending);
  }
  if (existsSync(pending)) {
    try {
      resumePublication();
    } catch (error) {
      // Keep the journal for retry without taking unrelated archives offline.
      console.warn("GPU Study publication still pending", error);
    }
  }

  // Reads remain available, but no new expensive writer may be admitted
  // behind an unresolved publication. Retry only the recorded transaction.
  function ensureWritable() {
    if (!existsSync(pending)) return;
    try { resumePublication(); }
    catch { fail("研究档登记恢复失败，请保留原档与恢复记录"); }
  }

  function ownsPublication(id: string) {
    if (!existsSync(pending)) return false;
    try { return journal.parse(json(pending)).id === id; }
    catch { return true; } // uncertain ownership: preserve, never discard
  }

  function manage(r: {
    action: string;
    key?: unknown;
    path?: unknown;
    name?: unknown;
  }) {
    const id = studyDigest.parse(r.key),
      row = records.get(id);
    if (!row) throw Error("未找到研究");
    if (r.action === "position") {
      if (row.trash) fail("研究已移至回收站");
      const path = z
        .string()
        .max(400)
        .regex(/^(\d+(\.\d+){0,95})?$/)
        .parse(r.path);
      write(bookmark(id), { path });
      return { path };
    }
    if (r.action === "export") {
      const dir = folder(join(exportsDir, randomUUID()));
      try {
        copyFileSync(file(id), join(dir, "study.rls"), constants.COPYFILE_EXCL);
        write(join(dir, "receipt.json"), { ...row.receipt, title: row.title });
      } catch (e) {
        rmSync(dir, { recursive: true, force: true });
        throw e;
      }
      return { path: dir };
    }
    if (r.action === "rename")
      records.set(id, { ...row, title: name.parse(r.name) });
    else if (r.action === "trash" || r.action === "restore")
      records.set(id, { ...row, trash: r.action === "trash" });
    else fail("未知操作");
    try {
      persist();
    } catch (e) {
      records.set(id, row);
      throw e;
    }
    return list();
  }
  return {
    home,
    library,
    revision: () => revision,
    list,
    publish,
    ensureWritable,
    ownsPublication,
    publishGpu(id: string, raw: unknown, title: string, expectedIdentity?:PublicationIdentity) {
      ensureWritable();
      const identity=archivePublicationIdentity(join(library,z.string().uuid().parse(id)+".rls"));
      if(expectedIdentity&&JSON.stringify(identity)!==JSON.stringify(expectedIdentity))fail("研究档已变化，需重新校验");
      write(pending, journal.parse({ id, receipt: raw, title, identity }));
      resumePublication();
    },
    manage,
    workbenchQuality(id: string, gameId: string, rootPotBb: number,
      recorded?: { halfCbb?: number | null; targetCbb?: number | null }) {
      const entry = records.get(id);
      const receipt = entry && !entry.trash && entry.receipt.gameId === gameId && status(entry)
        ? entry.receipt
        : undefined;
      return workbenchQuality(receipt, rootPotBb, recorded);
    },
    assessment(id: string) {
      const entry = records.get(id);
      if (!entry || entry.trash) return null;
      // Project only known desktop quality fields. Never expose catalog paths.
      const info = entry.receipt;
      if (typeof info.targetMet !== "boolean" && typeof info.halfCbb !== "number") return null;
      return {
        targetMet: typeof info.targetMet === "boolean" ? info.targetMet : null,
        audited: info.audited === true,
        scoreSource: info.scoreSource === "physical" || info.scoreSource === "training" ? info.scoreSource : null,
        halfCbb: typeof info.halfCbb === "number" ? info.halfCbb : null,
        targetCbb: typeof info.targetCbb === "number" ? info.targetCbb : null,
        rounds: typeof info.rounds === "number" ? info.rounds : null,
      };
    },
    find(key: string) {
      const id = key.replace(/^study-/, ""),
        entry = records.get(id);
      if (!entry) return;
      if (entry.trash) fail("研究已移至回收站");
      return { archive: file(id), digest: id, label: entry.title,
        ...(entry.receipt.analysisProfile === "fixed-policy-lazy/1" ? {analysisProfile:"fixed-policy-lazy/1" as const} : {}) };
    },
  };
}
