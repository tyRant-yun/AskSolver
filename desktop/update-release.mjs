// Build-time trust anchor, offline release signing and asset verification.
import { createPrivateKey, createPublicKey, createHash, sign, verify } from "node:crypto";
import { releaseBaseline } from "./release-baseline-policy.mjs";
import { verifyDelivery } from "./verify-release-delta.mjs";
import { buildDelta } from "./update-delta.mjs";
import { createReadStream } from "node:fs";
import { readFile, writeFile, stat, copyFile, mkdir, readdir } from "node:fs/promises";
import { basename, join, dirname } from "node:path";
import { constants } from "node:fs";

const [op, keyFile, serial, output, tag, zip, expectedKey, previous, previousTag, history] = process.argv.slice(2);
const maxBytes = 650 * 1024 ** 2; // UpdateTicket.MaxBytes
const protocol = "asksolver/tyRant-yun/AskSolver/win-x64/policy/1";
const zipName = "AskSolver-policy-win-x64.zip";
const ticketName = "AskSolver-policy-win-x64.ticket";
const stableTag = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const first = op==="sign-first" || op==="verify-first";
const signing = op==="sign" || op==="sign-first";
if (first && (serial!=="1" || !stableTag.test(tag) || tag.length>60 ||
    process.argv.length!==(signing?9:7)))
  throw Error("First release requires serial 1, a stable tag and no predecessor or delta.");
if (!first && (signing || op==="verify") && serial==="1")
  throw Error("Use sign-first or verify-first for sequence 1.");
const launcherTicket="AskSolver-policy-win-x64.installers.ticket";
const launchers=["standard","offline"];
const filename=variant=>"AskSolver-"+tag.slice(1)+"-win-x64"+(variant==="offline"?"-offline":"")+".exe";
const installerText=(commit,digest,hashes)=>[protocol+"/installers/1",serial,tag,commit,digest,
  ...launchers.map(v=>hashes[v]+"  "+filename(v))].join("\n");
async function checkInstallers(key,digest) {
  const names=await readdir(output);
  if(names.some(n=>/^(Riverline-win-x64\.|AskSolver-policy-win-x64\.delta)/i.test(n)))
    throw Error("Legacy and delta assets are forbidden on first release.");
  const path=join(output,launcherTicket);
  if((await stat(path)).size>8192) throw Error("Invalid installer ticket size.");
  const lines=(await readFile(path,"utf8")).split("\n");
  const commit=lines[3], signature=Buffer.from(lines[7]??"","base64");
  if(lines.length!==8 || !/^[a-f0-9]{40}$/.test(commit) || signature.toString("base64")!==lines[7] ||
     !verify("RSA-SHA256",Buffer.from(lines.slice(0,7).join("\n")),key,signature))
    throw Error("Installer ticket signature failed.");
  const hashes={};
  for(const v of launchers) hashes[v]=(await describeFile(join(output,filename(v)),maxBytes+16*1024**2)).digest;
  if(installerText(commit,digest,hashes)!==lines.slice(0,7).join("\n"))
    throw Error("Installer identity, channel or signed ZIP mismatch.");
  return {productCommit:commit,...hashes};
}
if (!/^[1-9]\d{0,8}$/.test(serial)) throw Error("Use an increasing integer release sequence.");
function xml(key) {
  const { kty, n, e } = key.export({ format: "jwk" });
  if (kty !== "RSA" || key.asymmetricKeyType !== "rsa" || key.asymmetricKeyDetails.modulusLength < 3072)
    throw Error("A release RSA public key of at least 3072 bits is required.");
  const b64 = v => Buffer.from(v, "base64url").toString("base64");
  return "<RSAKeyValue><Modulus>" + b64(n) + "</Modulus><Exponent>" + b64(e) + "</Exponent></RSAKeyValue>";
}
async function describeFile(path,limit=maxBytes) {
  const info = await stat(path);
  if (!info.isFile() || !info.size || info.size > limit) throw Error("Invalid release size");
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return { size: info.size, digest: hash.digest("hex") };
}
async function signer() {
  const bytes=keyFile==="-" ? await (await import("node:stream/consumers")).buffer(process.stdin) : await readFile(keyFile);
  try { return createPrivateKey(bytes); }
  catch { throw Error("Invalid release signing key."); }
  finally { bytes.fill(0); }
}
const pem = signing ? null : await readFile(keyFile, "utf8");
if (op === "anchor") {
  if (!pem.startsWith("-----BEGIN PUBLIC KEY-----")) throw Error("Provide ONLY the public SPKI PEM.");
  const key = xml(createPublicKey(pem));
  await writeFile(output, 'internal static class ReleasePin { internal const int Serial = '+serial+'; internal const string Key = "' + key + '"; }\n', { flag: "wx" });
} else if (op === "verify" || op === "verify-first") {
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
  const payload = await describeFile(join(output, zipName));
  if (payload.size !== Number(bytes) || payload.digest !== digest)
    throw Error("Update ZIP does not match the signed length and SHA-256.");
  if(first) {
    const installers=await checkInstallers(key,digest);
    console.log(JSON.stringify({tag,serial:1,bytes:payload.size,sha256:digest,decision:"first",...installers}));
  } else {
    const basis=await releaseBaseline(tag,zip,expectedKey,previous);
    const delivery=await verifyDelivery({out:output,key,serial,tag,bytes:payload.size,digest,
      sigLength:encodedSignature.length,baseDir:zip,expected:expectedKey,maxBytes});
    console.log(JSON.stringify({ tag, serial: Number(serial), bytes: payload.size, sha256: digest, ...basis, ...delivery }));
  }
} else if (signing) {
  if ((!stableTag.test(tag) && !/^v\d+\.\d+\.\d+-(?:preview|rc)\.\d+$/.test(tag)) || tag.length > 60)
    throw Error("Invalid release tag");
  if (basename(zip) !== zipName) throw Error("Use the update payload produced by pack-compact-trial.");
  const key = await signer();
  const anchor = await readFile(expectedKey, "utf8");
  if (anchor !== 'internal static class ReleasePin { internal const int Serial = '+serial+'; internal const string Key = "' + xml(createPublicKey(key)) + '"; }\n')
    throw Error("Release sequence or signer differs from the packaged client.");
  const { size, digest } = await describeFile(zip);
  const binding = JSON.parse(await readFile(zip + ".build.json","utf8"));
  if (stableTag.test(tag) && (typeof binding.productVersion !== "string" || "v"+binding.productVersion !== tag))
    throw Error("Stable release tag differs from the packaged product version; rebuild the matching clean stage.");
  if (binding.channel!==protocol || binding.sha256 !== digest || binding.serial !== Number(serial) || binding.anchor !== createHash("sha256").update(anchor).digest("hex"))
    throw Error("Payload does not match this build.");
  let installerWire;
  if(first) {
    if(!/^[a-f0-9]{40}$/.test(binding.productCommit) || binding.standard===binding.offline)
      throw Error("Expected distinct launchers and a Policy build identity.");
    for(const v of launchers) {
      const path=join(dirname(zip),"AskSolver-"+v+".exe");
      if((await describeFile(path,maxBytes+16*1024**2)).digest!==binding[v])
        throw Error("Launcher differs from packaged "+v+" build.");
    }
    const body=installerText(binding.productCommit,digest,binding);
    installerWire=body+"\n"+sign("RSA-SHA256",Buffer.from(body),key).toString("base64");
  }
  const text = [protocol,serial,tag,size,digest].join("\n");
  const ticket = text + "\n" + sign("RSA-SHA256", Buffer.from(text), key).toString("base64");
  let extra;
  let basis; if (!first && stableTag.test(tag)) basis=await releaseBaseline(tag,previous,previousTag,history);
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
  if (first) {
    for(const v of launchers)
      await copyFile(join(dirname(zip),"AskSolver-"+v+".exe"),join(output,filename(v)),constants.COPYFILE_EXCL);
    await writeFile(join(output,launcherTicket),installerWire,{flag:"wx"});
  }
  if (extra) {
    await writeFile(join(output,"AskSolver-policy-win-x64.delta"),extra.delta,{flag:"wx"});
    await writeFile(join(output,"AskSolver-policy-win-x64.delta.ticket"),extra.wire,{flag:"wx"});
  }
} else throw Error("Use anchor, sign-first, verify-first, sign or verify.");
