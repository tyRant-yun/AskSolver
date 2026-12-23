import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  renameSync,
  lstatSync,
  rmSync,
  copyFileSync,
  constants,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { studyDigest } from "../../contracts/solver/offline-study.ts";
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
    if (before && status(before)) {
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
      if (existsSync(file(key))) fail("档案已存在，请先检查原档");
      renameSync(temp, file(key));
      records.set(key, {
        title,
        created: new Date().toISOString(),
        receipt,
      });
      try {
        persist();
      } catch (e) {
        records.delete(key);
        renameSync(file(key), temp);
        throw e;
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
  });
  function resumePublication() {
    const row = journal.parse(json(pending));
    const key = row.receipt.manifestSha256;
    const temp = join(library, row.id + ".rls");
    const target = file(key);
    if (existsSync(temp)) {
      publish(temp, row.receipt, row.title, key);
      rmSync(temp, { force: true });
    } else if (!records.has(key)) {
      if (regular(target) !== row.receipt.archiveBytes) fail("研究档恢复失败");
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
    publishGpu(id: string, raw: unknown, title: string) {
      if (existsSync(pending)) resumePublication();
      write(pending, journal.parse({ id, receipt: raw, title }));
      resumePublication();
    },
    manage,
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
      return { archive: file(id), digest: id, label: entry.title };
    },
  };
}
