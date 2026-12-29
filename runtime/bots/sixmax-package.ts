import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve, toNamespacedPath } from "node:path";
import { compactPin, plainDirectory } from "../go-solver-assets.ts";
import { projectEnv } from "../project-env.ts";

// Defined for both DesktopV1 and its isolated build check. The Go parent
// deliberately supplies no application environment variables.
declare const __GO_HOST_SIXMAX__: boolean;
export const desktopBots =
  (typeof __GO_HOST_SIXMAX__ !== "undefined" && __GO_HOST_SIXMAX__) ||
  process.env.RIVERLINE_RELEASE === "1";
export const sixmaxId = "sixmax-reference/0.2" as const;
export const sixmaxOrigin = "452d624b56d149c0e402e38c5f10a42f678c849b";
export const sixmaxManifest =
  "a2eb5c07d973a66c9f87c3c139f8b27a8fc4db1689e869ddc132eb1aa08adcde";
export const sixmaxNotice =
  "f59138b7d096ec8913a0653a7e449d5abc357887af6a0c2db92784a7657c713a";
export const desktopAdapter = "runtime/bot-sixmax";
export const desktopNotice = "runtime/SIXMAX-NOTICE.md";
export const sixmaxAdapterDir = resolve(
  desktopBots ? desktopAdapter : "engines/bot-sixmax",
);
export const sixmaxPackageDir = join(sixmaxAdapterDir, "package");

function checkedFile(path: string, sha256: string, limit = 128 * 1024) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > limit)
    throw Error("六人Bot文件类型或长度不符");
  const bytes = readFileSync(path);
  if (createHash("sha256").update(bytes).digest("hex") !== sha256)
    throw Error("六人Bot来源清单不符");
  return bytes;
}

export function verifySixmaxPackage(
  directory = sixmaxPackageDir,
  adapterDirectory = sixmaxAdapterDir,
) {
  plainDirectory(adapterDirectory);
  if (resolve(directory) !== join(resolve(adapterDirectory), "package"))
    throw Error("六人Bot目录不符");
  // Trust the locked manifest bytes, never a self-consistent replacement of
  // both manifests, a module and the module's self-declared checksum.
  const source = JSON.parse(
    checkedFile(join(adapterDirectory, "source.json"), sixmaxManifest).toString(
      "utf8",
    ),
  ) as {
    id: string;
    version: string;
    contract: string;
    strategyStatus: string;
    strengthVerified: boolean;
    files: Record<string, string>;
    adapterFiles: Record<string, string>;
  };
  if (
    source.id !== sixmaxId ||
    source.version !== "0.2.0" ||
    source.contract !== "riverline-bot/2" ||
    source.strategyStatus !== "experimental-hand-authored" ||
    source.strengthVerified !== false
  )
    throw Error("六人Bot来源清单不符");
  const allowed = new Map<string, string>([
    ["source.json", sixmaxManifest],
    ["package/manifest.json", sixmaxManifest],
    ...Object.entries(source.adapterFiles),
    ...Object.entries(source.files).map(
      ([file, digest]) => ["package/" + file, digest] as const,
    ),
  ]);
  const dirs = new Set([
    "package",
    "package/sixmax_bot",
    "package/sixmax_bot/data",
  ]);
  function walk(dir: string, prefix = "") {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const name = prefix + entry.name;
      if (entry.isDirectory() && dirs.delete(name)) {
        const next = join(dir, entry.name);
        plainDirectory(next);
        walk(next, name + "/");
      } else {
        const expected = allowed.get(name);
        if (!entry.isFile() || !expected)
          throw Error("六人Bot发行文件集合不符");
        checkedFile(join(dir, entry.name), expected);
        allowed.delete(name);
      }
    }
  }
  walk(adapterDirectory);
  if (allowed.size || dirs.size) throw Error("六人Bot发行文件缺失");
  return source;
}

export function verifySixmaxNotice(path: string) {
  checkedFile(path, sixmaxNotice);
}

// The host verifies the full, immutable solver inventory at startup. Check
// the standalone Python search root again before spawning a fresh child.
// Neither a local venv, the PATH nor a manifest supplied by the user is trusted.
function embeddedPython(root: string, launch: boolean) {
  const compact = join(root, "compact"),
    dir = join(compact, "python");
  plainDirectory(compact);
  plainDirectory(dir);
  const manifest = JSON.parse(
    checkedFile(
      join(compact, "manifest.json"),
      compactPin.pin,
      1 << 20,
    ).toString("utf8"),
  ) as {
    files: { path: string; sha256: string; bytes: number }[];
  };
  const top = new Map<string, { sha256: string; bytes: number }>();
  const subdirs = new Set<string>();
  for (const f of manifest.files) {
    const [kind, file, sub] = f.path.split("/");
    if (kind !== "python") continue;
    if (sub) subdirs.add(file);
    else top.set(file, f);
  }
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    if (item.isDirectory() && subdirs.delete(item.name)) continue;
    const entry = top.get(item.name);
    if (!entry || !item.isFile()) throw Error("内置Python目录不符");
    if (launch || item.name === "python.exe" || item.name.endsWith("._pth"))
      checkedFile(join(dir, item.name), entry.sha256, entry.bytes);
    top.delete(item.name);
  }
  if (top.size || subdirs.size) throw Error("内置Python文件缺失");
  return join(dir, "python.exe");
}

export type SixmaxIssue = "missing" | "package" | "runtime";
export function sixmaxInstallation(
  root = resolve("."),
  desktop = desktopBots,
  launch = false,
) {
  const adapter = join(root, desktop ? desktopAdapter : "engines/bot-sixmax");
  if (!existsSync(adapter)) return { issue: "missing" as const };
  try {
    verifySixmaxPackage(join(adapter, "package"), adapter);
    if (desktop) verifySixmaxNotice(join(root, desktopNotice));
  } catch {
    return { issue: "package" as const };
  }
  try {
    const binary = desktop
      ? embeddedPython(root, launch)
      : (projectEnv("BOT_PYTHON") ??
        join(
          root,
          process.platform === "win32"
            ? ".venv-bot/Scripts/python.exe"
            : ".venv-bot/bin/python",
        ));
    if (!existsSync(binary)) throw Error("Python");
    // The embeddable python314._pth intentionally omits the script's directory.
    // Only add the authenticated adapter. The worker verifies its package again.
    const path = toNamespacedPath(adapter);
    const bootstrap =
      "import runpy,sys; d=sys.argv.pop(1); sys.path.insert(0,d); sys.argv=sys.argv[1:]; runpy.run_path(sys.argv[0],run_name='__main__')";
    return {
      binary,
      args: [
        "-I",
        "-S",
        "-B",
        "-u",
        "-c",
        bootstrap,
        path,
        join(path, "worker.py"),
        join(path, "package"),
      ],
      cwd: dirname(binary),
    };
  } catch {
    return { issue: "runtime" as const };
  }
}

export function sixmaxEnvironment() {
  const env: NodeJS.ProcessEnv = {};
  for (const name of ["SystemRoot", "TEMP", "TMP"])
    if (process.env[name]) env[name] = process.env[name];
  return env;
}
