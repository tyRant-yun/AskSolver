// Local trust only. No deployed notice health or acceptance claim.
import {readFile} from "node:fs/promises";
import {productionPolicy, spkiDigest} from "../runtime/notice-publication.ts";

const pem=await readFile(process.argv[2],"utf8");
if (!pem.startsWith("-----BEGIN PUBLIC KEY-----") || productionPolicy.stage!=="active" ||
    spkiDigest(pem)!==productionPolicy.updateSpkiSha256)
  throw Error("Expected the reviewed update SPKI, separate from the active notice keys.");
