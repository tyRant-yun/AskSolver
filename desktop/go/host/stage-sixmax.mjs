// DesktopV1 has already staged and verified its solver assets. The engines
// subtree is sealed, so keep this independent opponent beside practice-rules.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { plainDirectory } from "../../../runtime/go-solver-assets.ts";
import {
  desktopAdapter,
  desktopNotice,
  installedSixmaxPath,
  prepareSixmaxLaunch,
  sixmaxEnvironment,
  sixmaxId,
  sixmaxManifest,
  sixmaxNotice,
  sixmaxOrigin,
  verifySixmaxNotice,
  verifySixmaxPackage,
} from "../../../runtime/bots/sixmax-package.ts";

function check(ok, message) {
  if (!ok) throw Error("Six-max staging: " + message);
}

// A real decision is part of the packaging check. No network, product state,
// venv, system interpreter, synthetic ready frame or launch from the source.
function probe(out) {
  const command = prepareSixmaxLaunch(out, true);
  const sample = {
    contract: "riverline-bot/2",
    requestId: "00000000-0000-4000-8000-000000000001",
    handId: "00000000-0000-4000-8000-000000000002",
    sessionId: "00000000-0000-4000-8000-000000000003",
    revision: 0,
    sequence: 0,
    playerId: "seat-2",
    originPlayers: 6,
    actor: 2,
    dealerSeat: 5,
    street: 0,
    ownCards: ["As", "Ad"],
    board: [],
    stacks: [9950, 9900, 10000, 10000, 10000, 10000],
    startingStacks: Array(6).fill(10000),
    bets: [50, 100, 0, 0, 0, 0],
    active: Array(6).fill(true),
    pot: 150,
    smallBlind: 50,
    bigBlind: 100,
    handIndex: 1,
    history: [],
    legal: [
      { kind: "fold" },
      { kind: "call", amount: 100 },
      { kind: "raise", min: 200, max: 10000 },
    ],
    seed: "desktop-sixmax",
    budgetMs: 300,
  };
  let result;
  try {
    result = spawnSync(command.binary, command.args, {
      cwd: command.cwd,
      windowsHide: true,
      env: sixmaxEnvironment(),
      input: JSON.stringify(sample) + "\n",
      encoding: "utf8",
      timeout: 8000,
      maxBuffer: 32768,
    });
  } finally {
    command.release();
  }
  check(
    !result.error && result.status === 0,
    "bundled worker did not exit cleanly",
  );
  const frames = result.stdout
    .trimEnd()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line));
  const [hello, answer] = frames,
    reply = answer?.reply;
  check(
    frames.length === 2 &&
      hello?.ready === true &&
      hello.source === sixmaxId &&
      hello.contract === sample.contract &&
      answer?.ok === true &&
      reply?.source === sixmaxId &&
      ["requestId", "handId", "revision", "sequence"].every(
        (k) => reply[k] === sample[k],
      ) &&
      reply.fallback === null &&
      reply.action?.kind === "raise" &&
      reply.action.amount === 250,
    "handshake or opening action mismatch",
  );
}

export function stageSixmax(root, out) {
  plainDirectory(root);
  plainDirectory(out);
  const runtime = join(out, "runtime");
  if (!existsSync(runtime)) mkdirSync(runtime);
  plainDirectory(runtime);
  check(
    !existsSync(join(out, desktopAdapter)) &&
      !existsSync(join(out, desktopNotice)),
    "fresh output required",
  );
  const lock = readFileSync(join(root, "components.lock.json"));
  check(
    lock.equals(readFileSync(join(out, "components.lock.json"))),
    "component lock changed",
  );
  const pin = JSON.parse(lock).components.sixmax;
  check(
    pin?.repository === "https://github.com/tyRant-yun/AskSolver-Bot" &&
      pin.commit === sixmaxOrigin &&
      pin.files.length === 17,
    "component identity",
  );
  const adapter = join(root, "engines/bot-sixmax");
  const manifest = verifySixmaxPackage(
    join(adapter, "package"),
    adapter,
    false,
  );
  const notice = join(root, "desktop/go/host/SIXMAX-NOTICE.md");
  verifySixmaxNotice(notice);
  const remaining = new Set([
    ...Object.keys(manifest.adapterFiles),
    "source.json",
    "package/manifest.json",
    ...Object.keys(manifest.files).map((f) => "package/" + f),
  ]);
  for (const f of pin.files) {
    const name = f.productPath.slice("engines/bot-sixmax/".length);
    check(
      f.productPath === "engines/bot-sixmax/" + name && remaining.delete(name),
      "unexpected component path",
    );
    const origin = name.startsWith("package/sixmax_bot/")
      ? name.slice("package/".length)
      : "adapters/riverline_sixmax/" +
        (name === "package/manifest.json" ? "source.json" : name);
    const src = join(adapter, name);
    check(
      f.sourcePath === origin &&
        createHash("sha256").update(readFileSync(src)).digest("hex") ===
          f.sha256,
      "source or digest mismatch",
    );
    const dest = join(out, desktopAdapter, installedSixmaxPath(name));
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(src, dest, constants.COPYFILE_EXCL);
  }
  check(!remaining.size, "missing component bytes");
  copyFileSync(notice, join(out, desktopNotice), constants.COPYFILE_EXCL);
  probe(out);
  verifySixmaxPackage(
    join(out, desktopAdapter, "package"),
    join(out, desktopAdapter),
    true,
  );
  return {
    id: sixmaxId,
    commit: sixmaxOrigin,
    manifestSha256: sixmaxManifest,
    files: pin.files.length,
    installedTables: desktopAdapter + "/package/sixmax_bot/tables",
    notice: desktopNotice,
    noticeSha256: sixmaxNotice,
    embeddedPythonProbe: true,
  };
}
