// Build-time trust anchor and offline release signing. No network and no key generation.
import { createPrivateKey, createPublicKey, createHash, sign } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, writeFile, stat, copyFile, mkdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { constants } from "node:fs";

const [op, keyFile, serial, output, tag, zip, expectedKey] = process.argv.slice(2);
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
  if (!info.isFile() || !info.size || info.size > 650*1024**2) throw Error("Invalid release size");
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(zip)) hash.update(chunk);
  const digest = hash.digest("hex");
  const binding = JSON.parse(await readFile(zip + ".build.json","utf8"));
  if (binding.sha256 !== digest || binding.serial !== Number(serial) || binding.anchor !== createHash("sha256").update(anchor).digest("hex"))
    throw Error("Payload does not match this build.");
  const text = ["riverline/tyRant-yun/riverline/win-x64/cpu-s3/1",serial,tag,info.size,digest].join("\n");
  const ticket = text + "\n" + sign("RSA-SHA256", Buffer.from(text), key).toString("base64");
  await mkdir(output);
  await copyFile(zip, join(output, basename(zip)), constants.COPYFILE_EXCL);
  await writeFile(join(output,"Riverline-win-x64.ticket"),ticket,{flag:"wx"});
} else throw Error("Use anchor or sign.");
