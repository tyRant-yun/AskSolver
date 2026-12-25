// Build-time trust anchor, offline release signing and asset verification.
import { createPrivateKey, createPublicKey, createHash, sign, verify } from "node:crypto";
import { releaseBaseline } from "./release-baseline-policy.mjs";
import { verifyDelivery } from "./verify-release-delta.mjs";
import { buildDelta } from "./update-delta.mjs";
import { createReadStream } from "node:fs";
import { readFile, writeFile, stat, copyFile, mkdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { constants } from "node:fs";

const [op, keyFile, serial, output, tag, zip, expectedKey, previous, previousTag, history] = process.argv.slice(2);
const maxBytes = 650 * 1024 ** 2; // UpdateTicket.MaxBytes
const protocol = "riverline/tyRant-yun/riverline/win-x64/cpu-s3/1";
const zipName = "Riverline-win-x64.zip";
const ticketName = "Riverline-win-x64.ticket";
const stableTag = /^v\d+\.\d+\.\d+$/;
if (!/^[1-9]\d{0,8}$/.test(serial)) throw Error("Use an increasing integer release sequence.");
function xml(key) {
  const { kty, n, e } = key.export({ format: "jwk" });
  if (kty !== "RSA" || key.asymmetricKeyType !== "rsa" || key.asymmetricKeyDetails.modulusLength < 3072)
    throw Error("A release RSA public key of at least 3072 bits is required.");
  const b64 = v => Buffer.from(v, "base64url").toString("base64");
  return "<RSAKeyValue><Modulus>" + b64(n) + "</Modulus><Exponent>" + b64(e) + "</Exponent></RSAKeyValue>";
}
async function describeZip(path) {
  const info = await stat(path);
  if (!info.isFile() || !info.size || info.size > maxBytes) throw Error("Invalid release size");
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return { size: info.size, digest: hash.digest("hex") };
}
const pem = op === "sign" && keyFile === "-" ? await (await import("node:stream/consumers")).text(process.stdin) : await readFile(keyFile, "utf8");
if (op === "anchor") {
  if (!pem.startsWith("-----BEGIN PUBLIC KEY-----")) throw Error("Provide ONLY the public SPKI PEM.");
  const key = xml(createPublicKey(pem));
  await writeFile(output, 'internal static class ReleasePin { internal const int Serial = '+serial+'; internal const string Key = "' + key + '"; }\n', { flag: "wx" });
} else if (op === "verify") {
  if (!stableTag.test(tag) || tag.length > 60) throw Error("Use a stable release tag such as v0.2.2.");
  if (!pem.startsWith("-----BEGIN PUBLIC KEY-----")) throw Error("Provide ONLY the public SPKI PEM.");
  const key = createPublicKey(pem);
  xml(key); // Require the same public key type and size as the packaged trust anchor.
  const ticketPath = join(output, ticketName);
  const info = await stat(ticketPath);
  if (!info.isFile() || !info.size || info.size > 8192) throw Error("Invalid update ticket size.");
  const fields = (await readFile(ticketPath, "utf8")).split("\n");
  const [channel, sequence, releaseTag, bytes, digest, encodedSignature] = fields;
  if (fields.length !== 6 || channel !== protocol || sequence !== serial || releaseTag !== tag ||
      !/^[1-9]\d{0,8}$/.test(bytes) || Number(bytes) > maxBytes || !/^[a-f0-9]{64}$/.test(digest))
    throw Error("Update ticket does not match the stable release tag, sequence or channel.");
  const signature = Buffer.from(encodedSignature, "base64");
  if (signature.toString("base64") !== encodedSignature ||
      !verify("RSA-SHA256", Buffer.from(fields.slice(0, 5).join("\n")), key, signature))
    throw Error("Update ticket failed verification with the release public key.");
  const payload = await describeZip(join(output, zipName));
  if (payload.size !== Number(bytes) || payload.digest !== digest)
    throw Error("Update ZIP does not match the signed length and SHA-256.");
  const basis=await releaseBaseline(tag,zip,expectedKey,previous);
  const delivery=await verifyDelivery({out:output,key,serial,tag,bytes:payload.size,digest,
    sigLength:encodedSignature.length,baseDir:zip,expected:expectedKey,maxBytes});
  console.log(JSON.stringify({ tag, serial: Number(serial), bytes: payload.size, sha256: digest, ...basis, ...delivery }));
} else if (op === "sign") {
  if (!/^v\d+\.\d+\.\d+(?:-(?:preview|rc)\.\d+)?$/.test(tag) || tag.length > 60)
    throw Error("Invalid release tag");
  if (basename(zip) !== zipName) throw Error("Use the update payload produced by pack-compact-trial.");
  const key = createPrivateKey(pem);
  const anchor = await readFile(expectedKey, "utf8");
  if (anchor !== 'internal static class ReleasePin { internal const int Serial = '+serial+'; internal const string Key = "' + xml(createPublicKey(key)) + '"; }\n')
    throw Error("Release sequence or signer differs from the packaged client.");
  const { size, digest } = await describeZip(zip);
  const binding = JSON.parse(await readFile(zip + ".build.json","utf8"));
  if (stableTag.test(tag) && (typeof binding.productVersion !== "string" || "v"+binding.productVersion !== tag))
    throw Error("Stable release tag differs from the packaged product version; rebuild the matching clean stage.");
  if (binding.sha256 !== digest || binding.serial !== Number(serial) || binding.anchor !== createHash("sha256").update(anchor).digest("hex"))
    throw Error("Payload does not match this build.");
  const text = [protocol,serial,tag,size,digest].join("\n");
  const ticket = text + "\n" + sign("RSA-SHA256", Buffer.from(text), key).toString("base64");
  let extra;
  let basis; if (stableTag.test(tag)) basis=await releaseBaseline(tag,previous,previousTag,history);
  if (previous && previous!=="--no-compatible-base") {
    const baseZip = join(previous, zipName);
    const fields = (await readFile(join(previous,ticketName),"utf8")).split("\n");
    const [channel, seq, baseTag, baseSize, baseHash, signature] = fields;
    if (fields.length !== 6 || channel !== protocol || (basis && baseTag!==previousTag) ||
        !/^[1-9]\d{0,8}$/.test(seq) || Number(seq)>=Number(serial) ||
        !verify("RSA-SHA256",Buffer.from(fields.slice(0,5).join("\n")),createPublicKey(key),Buffer.from(signature,"base64")) ||
        !/^[1-9]\d{0,8}$/.test(baseSize) || Number(baseSize)>maxBytes || (await stat(baseZip)).size !== Number(baseSize))
      throw Error("Expected a previous signed standard release from the same channel");
    const base=await readFile(baseZip), target=await readFile(zip);
    const sha = data => createHash("sha256").update(data).digest("hex");
    if(sha(base)!==baseHash || sha(target)!==digest) throw Error("Update payload changed");
    const { delta, modules } = buildDelta(base,target);
    const body = [protocol+"/delta/1",serial,tag,digest,baseHash,delta.length,sha(delta)].join("\n");
    const wire = body+"\n"+sign("RSA-SHA256",Buffer.from(body),key).toString("base64");
    if (delta.length+wire.length < size) extra={delta,wire};
    console.log(JSON.stringify({fullBytes:size, deltaBytes:extra?.delta.length ?? null, ...basis, modules}));
  }
  if (basis?.exception) console.log(JSON.stringify(basis));
  await mkdir(output);
  await copyFile(zip, join(output, basename(zip)), constants.COPYFILE_EXCL);
  await writeFile(join(output,ticketName),ticket,{flag:"wx"});
  if (extra) {
    await writeFile(join(output,"Riverline-win-x64.delta"),extra.delta,{flag:"wx"});
    await writeFile(join(output,"Riverline-win-x64.delta.ticket"),extra.wire,{flag:"wx"});
  }
} else throw Error("Use anchor, sign or verify.");
