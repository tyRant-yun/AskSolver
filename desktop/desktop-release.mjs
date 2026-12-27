// Offline DesktopV1 packaging. Private PEM is accepted only through stdin for sign.
// The staging directory is trusted build output. Never sign an uploaded stage.
import { execFileSync } from "node:child_process";
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
  verify,
} from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve, relative, isAbsolute, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { strict as assert } from "node:assert";
import { fileURLToPath } from "node:url";
import { identity } from "./go/launcher/identity.mjs";

const launcher = fileURLToPath(new URL("./go/launcher/", import.meta.url));
const channel = "asksolver/tyRant-yun/AskSolver/win-x64/desktop/1";
const prefix = "AskSolver-desktop-win-x64";
const zip = prefix + ".zip",
  ticket = prefix + ".ticket",
  installers = prefix + ".installers.ticket";
const maxZIP = 1800 * 1024 ** 2,
  maxStarter = 32 * 1024 ** 2;
const channelFor = (tag) =>
  tag.includes("-preview.") ? channel + "/preview/1" : channel;
const exeName = (tag) => "AskSolver-" + tag.slice(1) + "-win-x64.exe";
const newline = (values) => values.join("\n");
const [op, ...args] = process.argv.slice(2);
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function size(path, limit) {
  const st = await lstat(path);
  assert(
    st.isFile() && st.size > 0 && st.size <= limit,
    "Invalid release asset",
  );
  return st.size;
}
async function small(path, limit = 8192) {
  await size(path, limit);
  return readFile(path);
}
async function describe(path, limit = maxZIP, range = {}) {
  await size(path, limit);
  const hash = createHash("sha256");
  let length = 0;
  for await (const block of createReadStream(path, range)) {
    length += block.length;
    assert(length <= limit);
    hash.update(block);
  }
  return [String(length), hash.digest("hex")];
}
async function publicAnchor(path) {
  const pem = await small(path);
  assert(pem.toString().startsWith("-----BEGIN PUBLIC KEY-----"));
  const key = createPublicKey(pem);
  const bits = key.asymmetricKeyDetails.modulusLength;
  assert(key.asymmetricKeyType === "rsa" && bits >= 3072 && bits <= 8192);
  return {
    key,
    pin: key.export({ format: "der", type: "spki" }).toString("base64"),
  };
}
async function signingKey(pin) {
  const parts = [];
  let bytes = 0;
  for await (const buf of process.stdin) {
    bytes += buf.length;
    assert(bytes <= 65536);
    parts.push(buf);
  }
  const raw = Buffer.concat(parts);
  try {
    const key = createPrivateKey(raw);
    assert(
      createPublicKey(key)
        .export({ format: "der", type: "spki" })
        .toString("base64") === pin,
      "Wrong release signer",
    );
    return key;
  } finally {
    raw.fill(0);
    for (const buf of parts) buf.fill(0);
  }
}
function signed(fields, key) {
  const body = newline(fields);
  return (
    body + "\n" + sign("RSA-SHA256", Buffer.from(body), key).toString("base64")
  );
}
function checked(raw, key, length) {
  const lines = raw.toString("ascii").split("\n");
  assert(
    raw.equals(Buffer.from(newline(lines), "ascii")) &&
      lines.length === length + 1,
  );
  const encoded = lines.pop();
  const signature = Buffer.from(encoded, "base64");
  assert(
    signature.toString("base64") === encoded &&
      verify("RSA-SHA256", Buffer.from(newline(lines)), key, signature),
    "Invalid release ticket",
  );
  return lines;
}
function tail(wire) {
  const b = Buffer.alloc(12);
  b.writeUInt32LE(wire.length);
  b.write("ASDESK01", 4);
  return b;
}
async function stageIdentity(stage, pin, serial, tag, commit, tree) {
  identity(serial, tag, commit);
  assert.match(tree, /^[a-f0-9]{64}$/);
  const starter = await small(join(stage, "AskSolver.exe"), maxStarter);
  assert(starter.includes(pin), "Missing SPKI anchor in starter");
  if (channelFor(tag) !== channel)
    assert(starter.includes(channelFor(tag)), "Starter lacks preview support");
  return [
    channelFor(tag),
    serial,
    tag,
    commit,
    ...(await describe(join(stage, zip))),
    tree,
    String(starter.length),
    sha(starter),
  ];
}
function goOptions() {
  return {
    cwd: launcher,
    encoding: "utf8",
    env: {
      ...process.env,
      GOENV: "off",
      GOFLAGS: "",
      GOWORK: "off",
      GOTOOLCHAIN: "local",
      GOPROXY: "off",
      CGO_ENABLED: "0",
      GOOS: "windows",
      GOARCH: "amd64",
    },
  };
}

async function pack(go, pem, serial, tag, commit, input, out) {
  identity(serial, tag, commit);
  const { pin } = await publicAnchor(pem);
  const payload = resolve(input),
    stage = resolve(out);
  const rel = relative(payload, stage);
  assert(
    isAbsolute(rel) || rel.startsWith(".." + sep),
    "Stage must be outside the payload",
  );
  await mkdir(stage);
  const options = goOptions();
  execFileSync(
    resolve(go),
    [
      "build",
      "-buildvcs=false",
      "-trimpath",
      "-ldflags=-s -w -H=windowsgui -X main.pin=" + pin,
      "-o",
      join(stage, "AskSolver.exe"),
      ".",
    ],
    options,
  );
  const tree = execFileSync(
    resolve(go),
    [
      "run",
      "-buildvcs=false",
      "-tags",
      "pack",
      ".",
      payload,
      join(stage, zip),
      tag,
      commit,
      JSON.stringify({ channel: channelFor(tag), tag, serial, pin }),
    ],
    options,
  ).trim();
  const fields = await stageIdentity(stage, pin, serial, tag, commit, tree);
  await writeFile(join(stage, "desktop.build"), newline(fields), {
    flag: "wx",
  });
  console.log(
    JSON.stringify({
      serial,
      tag,
      commit,
      tree,
      bytes: Number(fields[4]),
      archive: fields[5],
      starter: fields[8],
    }),
  );
}
async function issue(pem, stage, out) {
  const { pin } = await publicAnchor(pem);
  const fields = (await small(join(stage, "desktop.build")))
    .toString()
    .split("\n");
  const [, serial, tag, commit, , , tree] = fields;
  assert.deepEqual(
    fields,
    await stageIdentity(stage, pin, serial, tag, commit, tree),
  );
  const privateKey = await signingKey(pin);
  const wire = Buffer.from(signed(fields, privateKey));
  const name = exeName(tag);
  await mkdir(out);
  await copyFile(join(stage, zip), join(out, zip));
  await writeFile(join(out, ticket), wire, { flag: "wx" });
  async function* embedded() {
    yield* createReadStream(join(stage, "AskSolver.exe"));
    yield* createReadStream(join(out, zip));
    yield wire;
    yield tail(wire);
  }
  await pipeline(
    embedded(),
    createWriteStream(join(out, name), { flags: "wx" }),
  );
  const exe = await describe(join(out, name), maxZIP + maxStarter + 8204);
  const seal = signed(
    [
      channelFor(tag) + "/installers/1",
      serial,
      tag,
      commit,
      sha(wire),
      name,
      ...exe,
    ],
    privateKey,
  );
  await writeFile(join(out, installers), seal, { flag: "wx" });
  await writeFile(
    join(out, "SHA256.txt"),
    checksums(name, exe[1], fields[5], wire, seal),
    { flag: "wx" },
  );
  await inspect(pem, out, serial, tag, commit);
}
function checksums(name, exeHash, zipHash, wire, seal) {
  return newline([
    exeHash + "  " + name,
    zipHash + "  " + zip,
    sha(wire) + "  " + ticket,
    sha(seal) + "  " + installers,
    "",
  ]);
}
async function inspect(pem, out, serial, tag, commit) {
  identity(serial, tag, commit);
  const { key, pin } = await publicAnchor(pem);
  const wire = await small(join(out, ticket)),
    seal = await small(join(out, installers));
  const fields = checked(wire, key, 9),
    auth = checked(seal, key, 8);
  const name = exeName(tag),
    exe = join(out, name),
    max = maxZIP + maxStarter + 8204;
  assert.deepEqual(fields.slice(0, 6), [
    channelFor(tag),
    serial,
    tag,
    commit,
    ...(await describe(join(out, zip))),
  ]);
  assert.match(fields[6], /^[a-f0-9]{64}$/);
  const start = Number(fields[7]),
    end = start + Number(fields[4]);
  assert(Number.isInteger(start) && start > 0 && start <= maxStarter);
  const actual = await describe(exe, max);
  assert.deepEqual(auth, [
    channelFor(tag) + "/installers/1",
    serial,
    tag,
    commit,
    sha(wire),
    name,
    ...actual,
  ]);
  assert.equal(Number(actual[0]), end + wire.length + 12);
  const collect = async (range) => {
    const parts = [];
    for await (const chunk of createReadStream(exe, range)) parts.push(chunk);
    return Buffer.concat(parts);
  };
  const starter = await collect({ start: 0, end: start - 1 });
  assert(
    starter.includes(pin) &&
      sha(starter) === fields[8] &&
      String(starter.length) === fields[7],
  );
  assert.deepEqual(
    await describe(exe, max, { start, end: end - 1 }),
    fields.slice(4, 6),
  );
  assert(
    (await collect({ start: end })).equals(Buffer.concat([wire, tail(wire)])),
  );
  assert.equal(
    (await small(join(out, "SHA256.txt"))).toString(),
    checksums(name, actual[1], fields[5], wire, seal),
  );
  console.log(
    JSON.stringify({
      channel: channelFor(tag),
      serial,
      tag,
      commit,
      name,
      sha256: actual[1],
      bytes: Number(actual[0]),
      zipBytes: Number(fields[4]),
      tree: fields[6],
    }),
  );
}
// A delta is optional, separately checksummed, and signed only for a pair
// that the offline packer has authenticated and reconstructed byte-for-byte.
async function delta(go, pem, before, next, out) {
  const { pin, key } = await publicAnchor(pem);
  const creating = op === "delta";
  if (creating) await mkdir(out);
  const report = JSON.parse(
    execFileSync(
      resolve(go),
      [
        "run",
        "-buildvcs=false",
        "-tags",
        "pack",
        ".",
        op,
        pin,
        ...[before, next, out].map((p) => resolve(p)),
      ],
      goOptions(),
    ),
  );
  if (report.Useful) {
    const { Base, Target, Name, Bytes, Hash, Expanded } = report;
    assert.match(Base, /^[a-f0-9]{64}$/);
    assert.equal(Name, prefix + ".from-" + Base + ".delta");
    assert.deepEqual(await describe(join(out, Name)), [String(Bytes), Hash]);
    const fields = [
      channel + "/delta/1",
      Base,
      Target,
      String(Bytes),
      Hash,
      String(Expanded),
    ];
    const proof = join(out, Name + ".ticket");
    if (creating)
      await writeFile(proof, signed(fields, await signingKey(pin)), {
        flag: "wx",
      });
    const raw = await small(proof);
    assert.deepEqual(checked(raw, key, fields.length), fields);
    const sums = newline([
      Hash + "  " + Name,
      sha(raw) + "  " + Name + ".ticket",
      "",
    ]);
    const list = join(out, "SHA256.delta.txt");
    if (creating) await writeFile(list, sums, { flag: "wx" });
    assert.equal((await small(list)).toString(), sums);
  }
  console.log(JSON.stringify(report));
}
if (["delta", "verify-delta"].includes(op) && args.length === 5)
  await delta(...args);
else if (op === "pack" && args.length === 7) await pack(...args);
else if (op === "sign" && args.length === 3) await issue(...args);
else if (op === "verify" && args.length === 5) await inspect(...args);
else
  throw Error(
    "Expected pack GO PUBLIC SERIAL TAG COMMIT PAYLOAD STAGE | sign PUBLIC STAGE OUT < key.pem | verify PUBLIC OUT SERIAL TAG COMMIT | delta GO PUBLIC FROM TO OUT < key.pem | verify-delta GO PUBLIC FROM TO OUT",
  );
