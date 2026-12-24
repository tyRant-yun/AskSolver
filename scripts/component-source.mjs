import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

export function verifySourceFile(directory, component, entry, name) {
  if (
    !/^[0-9a-f]{40}$/.test(component.commit) ||
    !entry.sourcePath ||
    entry.sourcePath
      .split(/[\\/]/)
      .some((part) => !part || part === "." || part === "..") ||
    entry.sourcePath.includes(":")
  )
    throw Error("Invalid immutable component source path");
  const bytes = execFileSync(
    "git",
    ["show", `${component.commit}:${entry.sourcePath}`],
    {
      cwd: directory,
      windowsHide: true,
      maxBuffer: 32 * 1024 * 1024,
      timeout: 10_000,
    },
  );
  if (createHash("sha256").update(bytes).digest("hex") !== entry.sha256)
    throw Error(`${name}: fixed source differs: ${entry.sourcePath}`);
}
