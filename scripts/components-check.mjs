import { readFileSync, mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { resolve, relative, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { verifySourceFile } from "./component-source.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const lock = JSON.parse(
  readFileSync(new URL("../components.lock.json", import.meta.url), "utf8"),
);
const fingerprint = (bytes) => createHash("sha256").update(bytes).digest("hex");
const verifySource = process.argv.includes("--verify-source");
// A PR may change both the vendored bytes and their lock hashes. Compare against
// immutable Git objects, not against a checkout (whose worktree can also be edited).
const trustedRepositories = new Set([
  "https://github.com/tyRant-yun/AskSolver-Core",
  "https://github.com/tyRant-yun/AskSolver-Bot",
]);
const temporary = verifySource
  ? mkdtempSync(resolve(tmpdir(), "asksolver-source-"))
  : undefined;
const repositories = new Map();
const fetched = new Set();
function git(args, cwd, encoding) {
  return execFileSync("git", args, {
    cwd,
    encoding,
    windowsHide: true,
    maxBuffer: 32 * 1024 * 1024,
    timeout: 120_000,
  });
}
function fetchCommit(component) {
  if (
    !trustedRepositories.has(component.repository) ||
    !/^[0-9a-f]{40}$/.test(component.commit)
  )
    throw Error("Untrusted component source or non-immutable commit");
  let directory = repositories.get(component.repository);
  if (!directory) {
    directory = resolve(temporary, component.repository.split("/").at(-1));
    mkdirSync(directory);
    git(["init", "--bare", "--quiet"], directory, "utf8");
    repositories.set(component.repository, directory);
  }
  const key = `${component.repository}:${component.commit}`;
  if (!fetched.has(key)) {
    git(
      [
        "fetch",
        "--quiet",
        "--no-tags",
        "--depth=1",
        component.repository,
        component.commit,
      ],
      directory,
      "utf8",
    );
    fetched.add(key);
  }
  return directory;
}
let checked = 0;
let verifiedSource = 0;
try {
  for (const [name, component] of Object.entries(lock.components)) {
    const sourceArgument = process.argv.find((a) => a.startsWith(`--${name}=`));
    const sourceRoot = sourceArgument
      ? resolve(sourceArgument.slice(name.length + 3))
      : undefined;
    if (sourceRoot) {
      const actual = execFileSync("git", ["rev-parse", "HEAD"], {
        cwd: sourceRoot,
        encoding: "utf8",
        windowsHide: true,
      }).trim();
      if (actual !== component.commit)
        throw Error(`${name}: checkout differs from fixed component commit`);
    }
    const canonical = verifySource ? fetchCommit(component) : sourceRoot;
    for (const entry of component.files) {
      const destination = resolve(root, entry.productPath);
      const delta = relative(root, destination);
      if (isAbsolute(delta) || delta.startsWith(".."))
        throw Error("Component path escapes product");
      if (fingerprint(readFileSync(destination)) !== entry.sha256)
        throw Error(`${name}: product snapshot drift: ${entry.productPath}`);
      if (canonical) {
        verifySourceFile(canonical, component, entry, name);
        ++verifiedSource;
      }
      ++checked;
    }
  }
} finally {
  if (temporary) rmSync(temporary, { recursive: true, force: true });
}
console.log(
  `Verified ${checked} pinned component files in product snapshots; ${verifiedSource} against immutable source commits`,
);
