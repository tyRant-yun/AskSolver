import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const sourceNoticeFiles = [
  "LICENSE",
  "LICENSE-SCOPE.md",
  "CORRESPONDING-SOURCE.md",
  "skills/asksolver-research/LICENSE",
];
const json = (dir, path) =>
  JSON.parse(readFileSync(join(dir, path), "utf8"));
const productRepo = "https://github.com/tyRant-yun/AskSolver";
const coreRepo = "https://github.com/tyRant-yun/AskSolver-Core";
const sha = (value) => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);

function sourceLink(name, repo, commit) {
  if (!sha(commit) || !/^https:\/\/github\.com\/tyRant-yun\/[A-Za-z-]+$/.test(repo))
    throw Error("Invalid source identity: " + name);
  return name + ": " + repo + "/tree/" + commit + "\n  Source ZIP: " +
    repo + "/archive/" + commit + ".zip";
}

/** The package identifies what was built, never current upstream main. */
export function sourceGuide(payload, product = resolve(".")) {
  const build = json(payload, "dist/build.json");
  const lock = json(payload, "components.lock.json");
  const expectedLock = json(product, "components.lock.json");
  const compact = json(payload, "compact/manifest.json");
  const native = json(payload, "native/solver-manifest.json");
  const cpuPin = json(product, "contracts/solver/compact-worker.json");
  const gpuPin = json(product, "contracts/solver/resident-worker.json");
  if (
    JSON.stringify(lock) !== JSON.stringify(expectedLock) ||
    build.productVersion !== json(product, "package.json").version ||
    compact.sourceCommit !== cpuPin.sourceCommit ||
    compact.studySourceCommit !== gpuPin.mainlineWorkerSource ||
    native.solverCommit !== expectedLock.components.solver.commit ||
    native.upstreamCommit !== "9d1509fe5077d019825f833eed04b16d342dfda1"
  ) throw Error("Corresponding Source does not match the packaged component pins");
  // The runtime opens this metadata at startup, even without a Bot package.
  const path = "engines/bot/source.json";
  const entries = expectedLock.components.bot.files.filter(file => file.productPath === path);
  const staged = join(payload, path);
  if (entries.length !== 1 || !lstatSync(staged, { throwIfNoEntry: false })?.isFile() ||
      createHash("sha256").update(readFileSync(staged)).digest("hex") !== entries[0].sha256)
    throw Error("Packaged Bot metadata does not match components.lock.json");
  const commit = build.productCommit;
  const links = [
    sourceLink("AskSolver product, UI, service, CLI, Skill and installer scripts", productRepo, commit),
    sourceLink("Compact CPU", coreRepo, compact.sourceCommit),
    sourceLink("Shared Study reader used by the product", coreRepo, compact.studySourceCommit),
    sourceLink("Legacy compatibility source", coreRepo, native.solverCommit),
    "Legacy wrapper source is also present locally at native/postflop-source.zip. Pinned upstream AGPL: https://github.com/b-inary/postflop-solver/tree/" + native.upstreamCommit,
  ];
  for (const [name, component] of Object.entries(lock.components)) {
    if (name !== "solver")
      links.push(sourceLink("Product snapshot origin " + name + " (not all snapshots executable in this package)", component.repository, component.commit));
  }
  if (existsSync(join(payload, "gpu"))) {
    const gpu = json(payload, "gpu/resident-manifest.json");
    if (gpu.sourceCommit !== gpuPin.mainlineWorkerSource)
      throw Error("Corresponding Source does not match the GPU component pin");
    links.push(sourceLink("Resident GPU and kernel source", coreRepo, gpu.sourceCommit));
  }
  if (existsSync(join(payload, "study-runtime")))
    links.push(sourceLink("Study runtime and evaluator source", coreRepo, gpuPin.mainlineWorkerSource));
  return [
    "# AskSolver Corresponding Source / 对应源代码",
    "",
    "The first-party program is licensed under AGPL-3.0-or-later. See LICENSE and LICENSE-SCOPE.md in this package. These immutable source links are available without charge from the project repositories:",
    "",
    ...links.flatMap((link) => ["- " + link, ""]),
    "The exact product source above includes package-lock.json, component snapshots and components.lock.json, dependency identities, interfaces, and the build/install scripts. Use the pinned source revisions, not a later branch tip.",
    "",
    "Build and installation instructions at the packaged product commit:",
    ...["CONTRIBUTING.md", "desktop/stage-compact-trial.ps1", "desktop/stage-resident.mjs",
      "desktop/prepare-trial.ps1", "desktop/build-cpu-assets.mjs", "desktop/pack-compact-trial.ps1",
      "docs/windows-release-updates.md"].map((file) => "- " + productRepo + "/blob/" + commit + "/" + file),
    "",
    "Runtime/toolchain dependencies remain separately licensed. The locked npm dependencies, published Python wheels and build-tool identities are specified by the corresponding source and manifests; retain the included JAVASCRIPT-NOTICES.txt, NODE-LICENSE.txt, Python distribution notices and WebView2 SDK license. NVIDIA drivers and driver/toolkit components are not relicensed by AskSolver.",
    "",
  ].join("\n");
}

export function stageSourceNotices(payload, product = resolve(".")) {
  const guide = sourceGuide(payload, product);
  for (const file of ["LICENSE", "LICENSE-SCOPE.md"]) {
    writeFileSync(join(payload, file), readFileSync(join(product, file)), { flag: "wx" });
  }
  writeFileSync(join(payload, "CORRESPONDING-SOURCE.md"), guide, { flag: "wx" });
  verifySourceNotices(payload, product);
}

export function verifyCoachArtwork(payload, product = resolve(".")) {
  // A code-only distribution may omit the optional portraits. If distributed,
  // their notice and the exact licensed files must travel together.
  const prefix = "dist/coach-skins";
  const art = ["deepseek-whale.png", "gpt-dragon.png"].filter(
    (file) => existsSync(join(payload, prefix, file)),
  );
  if (art.length === 0) return;
  for (const file of [...art, "NOTICE.txt"]) {
    const staged = join(payload, prefix, file);
    if (!existsSync(staged) || !readFileSync(staged).equals(
      readFileSync(join(product, "public/coach-skins", file)),
    )) throw Error("Missing or incorrect optional coach artwork or license notice: " + file);
  }
}

export function verifySourceNotices(payload, product = resolve(".")) {
  verifyCoachArtwork(payload, product);
  for (const file of ["LICENSE", "LICENSE-SCOPE.md", "skills/asksolver-research/LICENSE"]) {
    if (!readFileSync(join(payload, file)).equals(readFileSync(join(product, file))))
      throw Error("Incorrect package license notice: " + file);
  }
  if (!readFileSync(join(payload, "LICENSE")).equals(readFileSync(join(payload, "skills/asksolver-research/LICENSE"))))
    throw Error("Skill license differs from project license");
  if (readFileSync(join(payload, "CORRESPONDING-SOURCE.md"), "utf8") !== sourceGuide(payload, product))
    throw Error("Incorrect package Corresponding Source");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [mode, payload] = process.argv.slice(2);
  if (mode !== "verify" || !payload) throw Error("Usage: source-license.mjs verify <payload>");
  verifySourceNotices(resolve(payload));
  console.log("Verified packaged license notices and exact Corresponding Source");
}
