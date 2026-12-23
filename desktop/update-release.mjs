// Build-time trust anchor and offline release signing. No network and no key generation.
import { createPrivateKey, createPublicKey, createHash, sign, verify } from "node:crypto";
import { buildDelta } from "./update-delta.mjs";
import { createReadStream } from "node:fs";
import { readFile, writeFile, stat, copyFile, mkdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { constants } from "node:fs";

const [op, keyFile, serial, output, tag, zip, expectedKey, previous] = process.argv.slice(2);
const maxBytes = 650 * 1024 ** 2; // UpdateTicket.MaxBytes
if (!/^[1-9]\d{0,8}$/.test(serial)) throw Error("Use an increasing integer release sequence.");
function xml(key) {
  const { kty, n, e } = key.export({ format: "jwk" });
  if (kty !== "RSA" || key.asymmetricKeyType !== "rsa" || key.asymmetricKeyDetails.modulusLength < 3072)
    throw Error("A release RSA public key of at least 3072 bits is required.");
  const b64 = v => Buffer.from(v, "base64url").toString("base64");
  return "<RSAKeyValue><Modulus>" + b64(n) + "</Modulus><Exponent>" + b64(e) + "</Exponent></RSAKeyValue>";
}
const pem = op === "sign" && keyFile === "-" ? await (await import("node:stream/consumers")).text(process.stdin) : await readFile(keyFile, "utf8");
if (op === "anchor") {
  if (!pem.startsWith("-----BEGIN PUBLIC KEY-----")) throw Error("Provide ONLY the public SPKI PEM.");
  const key = xml(createPublicKey(pem));
  await writeFile(output, 'internal static class ReleasePin { internal const int Serial = '+serial+'; internal const string Key = "' + key + '"; }\n', { flag: "wx" });
} else if (op === "sign") {
  if (!/^v\d+\.\d+\.\d+(?:-(?:preview|rc)\.\d+)?$/.test(tag) || tag.length > 60)
    throw Error("Invalid release tag");
  if (basename(zip) !== "Riverline-win-x64.zip") throw Error("Use the update payload produced by pack-compact-trial.");
  const key = createPrivateKey(pem);
  const anchor = await readFile(expectedKey, "utf8");
  if (anchor !== 'internal static class ReleasePin { internal const int Serial = '+serial+'; internal const string Key = "' + xml(createPublicKey(key)) + '"; }\n')
    throw Error("Release sequence or signer differs from the packaged client.");
  const info = await stat(zip);
  if (!info.isFile() || !info.size || info.size > maxBytes) throw Error("Invalid release size");
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(zip)) hash.update(chunk);
  const digest = hash.digest("hex");
  const binding = JSON.parse(await readFile(zip + ".build.json","utf8"));
  if (binding.sha256 !== digest || binding.serial !== Number(serial) || binding.anchor !== createHash("sha256").update(anchor).digest("hex"))
    throw Error("Payload does not match this build.");
  const text = ["riverline/tyRant-yun/riverline/win-x64/cpu-s3/1",serial,tag,info.size,digest].join("\n");
  const ticket = text + "\n" + sign("RSA-SHA256", Buffer.from(text), key).toString("base64");
  let extra;
  if (previous) {
    const baseZip = join(previous, "Riverline-win-x64.zip");
    const fields = (await readFile(join(previous,"Riverline-win-x64.ticket"),"utf8")).split("\n");
    const [protocol, seq, , size, baseHash, signature] = fields;
    if (fields.length !== 6 || protocol !== text.split("\n")[0] ||
        !/^[1-9]\d{0,8}$/.test(seq) || Number(seq)>=Number(serial) ||
        !verify("RSA-SHA256",Buffer.from(fields.slice(0,5).join("\n")),createPublicKey(key),Buffer.from(signature,"base64")) ||
        !/^[1-9]\d{0,8}$/.test(size) || Number(size)>maxBytes || (await stat(baseZip)).size !== Number(size))
      throw Error("Expected a previous signed standard release from the same channel");
    const base=await readFile(baseZip), target=await readFile(zip);
    const sha = data => createHash("sha256").update(data).digest("hex");
    if(sha(base)!==baseHash || sha(target)!==digest) throw Error("Update payload changed");
    const { delta, modules } = buildDelta(base,target);
    const body = [protocol+"/delta/1",serial,tag,digest,baseHash,delta.length,sha(delta)].join("\n");
    const wire = body+"\n"+sign("RSA-SHA256",Buffer.from(body),key).toString("base64");
    if (delta.length+wire.length < info.size) extra={delta,wire};
    console.log(JSON.stringify({fullBytes:info.size, deltaBytes:extra?.delta.length ?? null, modules}));
  }
  await mkdir(output);
  await copyFile(zip, join(output, basename(zip)), constants.COPYFILE_EXCL);
  await writeFile(join(output,"Riverline-win-x64.ticket"),ticket,{flag:"wx"});
  if (extra) {
    await writeFile(join(output,"Riverline-win-x64.delta"),extra.delta,{flag:"wx"});
    await writeFile(join(output,"Riverline-win-x64.delta.ticket"),extra.wire,{flag:"wx"});
  }
} else throw Error("Use anchor or sign.");
