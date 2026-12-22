import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { createInterface } from "node:readline";
import { z } from "zod";
import { studyDigest } from "../../contracts/solver/offline-study.ts";

const absolute = z.string().refine(isAbsolute);
const settings = z
  .object({
    python: absolute,
    viewer: absolute,
    viewerSha256: studyDigest,
    archives: z
      .array(
        z
          .object({
            label: z.string().trim().min(1).max(100),
            archive: absolute,
            manifestSha256: studyDigest,
          })
          .strict(),
      )
      .min(1)
      .max(16),
  })
  .strict();
type Settings = z.infer<typeof settings>;
type Entry = Settings["archives"][number];

function stamp(file: string) {
  const s = lstatSync(file, { bigint: true });
  if (!s.isFile() || !s.size) throw Error("Invalid offline study file");
  return [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(":");
}

// Only the host may select the interpreter and executable. A solutions folder,
// HTTP request or archive cannot supply code or change the trusted digest.
export function readStudyConfig(file: string) {
  if (!isAbsolute(file) || lstatSync(file).size > 65536)
    throw Error("Invalid study config");
  const config = settings.parse(JSON.parse(readFileSync(file, "utf8")));
  if (
    new Set(config.archives.map((a) => a.manifestSha256)).size !==
    config.archives.length
  )
    throw Error("Duplicate study digest");
  return config;
}

export class StudyReader {
  private readonly child;
  private readonly lines;
  private readonly exited;
  private readonly original;
  private pending: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(
    config:
      | Settings
      | { python: string; evaluationRoot: string; compact?: true },
    readonly entry: Entry,
  ) {
    this.original = stamp(entry.archive);
    if (
      "viewer" in config &&
      (!config.viewer.endsWith(".pyz") ||
        lstatSync(config.viewer).size > 16 * 1024 ** 2 ||
        createHash("sha256")
          .update(readFileSync(config.viewer))
          .digest("hex") !== config.viewerSha256)
    )
      throw Error("Unexpected offline reader");
    this.child = spawn(
      config.python,
      [
        "-I",
        ...("viewer" in config ? ["-S"] : []),
        "-B",
        ...("viewer" in config
          ? [config.viewer]
          : [
              "-c",
              "import sys;sys.path.insert(0,sys.argv.pop(1));from study.view import main;raise SystemExit(main())",
              config.evaluationRoot,
            ]),
        entry.archive,
        entry.manifestSha256,
        "serve",
      ],
      { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] },
    );
    this.exited = new Promise<void>((resolve) =>
      this.child.once("close", () => {
        this.closed = true;
        resolve();
      }),
    );
    this.lines = createInterface({
      input: this.child.stdout,
      crlfDelay: Infinity,
    })[Symbol.asyncIterator]();
    this.child.once("error", () => this.close());
    this.child.stdin.on("error", () => this.close());
  }

  async start() {
    z.object({ ready: z.literal(true) })
      .strict()
      .parse(await this.receive());
  }

  available() {
    try {
      return !this.closed && stamp(this.entry.archive) === this.original;
    } catch {
      return false;
    }
  }

  // The JSONL protocol has no request IDs. Never reuse a timed-out stream.
  private async receive(): Promise<unknown> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const line = await Promise.race([
        this.lines.next(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(Error("Offline reader deadline exceeded")),
            30000,
          );
        }),
      ]);
      if (line.done || !this.available())
        throw Error("Offline study unavailable or changed");
      const result: unknown = JSON.parse(line.value);
      if (!result || typeof result !== "object" || "error" in result)
        throw Error("Offline reader refused request");
      return result;
    } catch (error) {
      await this.close();
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  request<T>(
    schema: z.ZodType<T>,
    request:
      | {
          op: "node" | "range" | "meta" | "chance";
          path?: (string | number)[];
          seat?: 0 | 1;
        }
      | {
          op: "contributions";
          path: (string | number)[];
          seat: 0 | 1;
          combo: string;
        },
  ) {
    const result = this.pending.then(async () => {
      if (this.closed) throw Error("Offline study closed");
      this.child.stdin.write(JSON.stringify(request) + "\n");
      return schema.parse(await this.receive());
    });
    this.pending = result.then(
      () => {},
      () => this.close(),
    );
    return result;
  }

  close() {
    if (!this.closed) {
      this.closed = true;
      this.child.kill();
    }
    return this.exited;
  }
}
