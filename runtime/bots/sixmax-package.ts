import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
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

// The DesktopV1 launcher reserves every "data" path component for user data.
// Only the installed directory name changes. Source, manifest and hashes keep
// their original, canonical names and the Python worker verifies those again.
export function installedSixmaxPath(name: string) {
  return name.replace(
    /^package\/sixmax_bot\/data(?=\/|$)/,
    "package/sixmax_bot/tables",
  );
}

export function verifySixmaxPackage(
  directory = sixmaxPackageDir,
  adapterDirectory = sixmaxAdapterDir,
  installed = desktopBots && resolve(adapterDirectory) === sixmaxAdapterDir,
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
  const local = (name: string) =>
    installed ? installedSixmaxPath(name) : name;
  const allowed = new Map<string, string>([
    ["source.json", sixmaxManifest],
    ["package/manifest.json", sixmaxManifest],
    ...Object.entries(source.adapterFiles),
    ...Object.entries(source.files).map(
      ([file, digest]) => [local("package/" + file), digest] as const,
    ),
  ]);
  const dirs = new Set([
    "package",
    "package/sixmax_bot",
    local("package/sixmax_bot/data"),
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
  let source;
  try {
    source = verifySixmaxPackage(join(adapter, "package"), adapter, desktop);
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
      adapter,
      files: source.files,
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

/** Private one-generation view of the frozen package. Desktop sets TEMP to
 * its own data root. No directory supplied by a hand or previous run is used.
 * Only pinned bytes enter the copy. The adapter itself runs from the app.
 */
export function prepareSixmaxLaunch(
  root = resolve("."),
  desktop = desktopBots,
) {
  const checked = sixmaxInstallation(root, desktop, true);
  if (checked.issue) throw Error("六人 Bot 安装校验失败，请恢复原版组件后重试");
  let view: string | undefined;
  const release = () => {
    if (!view) return;
    try {
      plainDirectory(view);
      rmSync(view, {
        recursive: true,
        force: true,
        maxRetries: 1,
        retryDelay: 10,
      });
      view = undefined;
    } catch {
      // Retry at child close if a file was still held during ready.
      // Leftovers are never opened by another generation.
    }
  };
  try {
    if (desktop) {
      const parent = resolve(tmpdir());
      plainDirectory(parent);
      view = mkdtempSync(join(parent, "asksolver-sixmax-"));
      plainDirectory(view);
      mkdirSync(join(view, "sixmax_bot"));
      mkdirSync(join(view, "sixmax_bot/data"));
      for (const [name, sha] of Object.entries({
        "manifest.json": sixmaxManifest,
        ...checked.files,
      })) {
        const bytes = checkedFile(
          join(checked.adapter, installedSixmaxPath("package/" + name)),
          sha,
        );
        writeFileSync(join(view, name), bytes, { flag: "wx", mode: 0o600 });
      }
      checked.args[checked.args.length - 1] = toNamespacedPath(view);
    }
    return {
      binary: checked.binary,
      args: checked.args,
      cwd: checked.cwd,
      release,
    };
  } catch {
    release();
    throw Error("六人 Bot 启动文件准备失败，请检查临时目录与安装完整性");
  }
}

export function sixmaxEnvironment() {
  const env: NodeJS.ProcessEnv = {};
  for (const name of ["SystemRoot", "TEMP", "TMP"])
    if (process.env[name]) env[name] = process.env[name];
  return env;
}
