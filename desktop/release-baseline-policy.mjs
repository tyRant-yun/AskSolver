import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
const stable=/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
function version(tag){
  const m=stable.exec(tag);
  if(!m)throw Error("Stable release tag required");
  return m.slice(1).map(Number);
}
function compare(a,b){for(let i=0;i<3;i++)if(a[i]!==b[i])return a[i]-b[i];return 0;}
const required=["AskSolver-policy-win-x64.zip","AskSolver-policy-win-x64.ticket"];
export async function releaseBaseline(tag,base,expected,history){
  if(!base||!expected||!history)throw Error("Stable updates require the official stable release history and previous signed ZIP/tag, or an evidenced exception");
  const data=await readFile(history);
  const pages=JSON.parse(data);
  if(!Array.isArray(pages))throw Error("Invalid release history");
  const releases=pages.flat();
  if(releases.some(x=>!x||typeof x.tag_name!=="string"||typeof x.draft!=="boolean"||typeof x.prerelease!=="boolean"||!Array.isArray(x.assets)))throw Error("Incomplete release history records");
  const target=version(tag);
  // Releases on the prior epoch cannot supply a base, even in the same repository.
  const candidates=releases.filter(x=>x.assets.some(a=>a?.name?.startsWith("AskSolver-policy-win-x64."))&&x.draft===false&&x.prerelease===false&&stable.test(x.tag_name)&&compare(version(x.tag_name),target)<0)
    .sort((a,b)=>compare(version(b.tag_name),version(a.tag_name)));
  const prior=candidates[0];
  const evidence={historySha256:createHash("sha256").update(data).digest("hex"),previousStableTag:prior?.tag_name??null};
  if(prior&&candidates.filter(x=>x.tag_name===prior.tag_name).length!==1)throw Error("Ambiguous prior stable release");
  if(base==="--no-compatible-base"){
    if(expected.trim().length<12||expected.length>500)throw Error("A documented exception is required");
    if(!prior)throw Error("Use the explicit sequence 1 first release command");
    const code=version(prior.tag_name)[0]!==target[0]?"major-version":null;
    if(!code&&(!Array.isArray(prior.assets)||!required.some(n=>!prior.assets.some(a=>a?.name===n&&a.state==="uploaded"))))
      throw Error("Same-major release with a published baseline cannot waive delta generation");
    if(prior&&!expected.includes(prior.tag_name))throw Error("Exception must identify the prior stable tag");
    return {...evidence,exception:code??"missing-published-baseline",reason:expected.trim()};
  }
  if(!prior||prior.tag_name!==expected)throw Error("Use the immediately preceding published stable tag");
  if(required.some(n=>prior.assets.filter(a=>a?.name===n&&a.state==="uploaded").length!==1))
    throw Error("Missing or ambiguous published Policy base");
  return evidence;
}