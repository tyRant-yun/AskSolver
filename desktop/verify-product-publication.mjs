// Run against the packed release draft, before making it public. This composes
// the existing signed-asset gate with the field checks, not another updater.
import {execFileSync} from "node:child_process";
import {resolve} from "node:path";
import {readFileSync} from "node:fs";
import {releaseBaseline} from "./release-baseline-policy.mjs";
import {verifyPublishedNative} from "../scripts/field-acceptance.mjs";
import {isProductOrigin} from "./require-main-baseline.mjs";
import {releaseFacts,verifyLifecycleEvidence} from "./release-lifecycle-evidence.mjs";
import {readReleaseCI} from "./release-ci-evidence.mjs";
const [key,serial,assets,tag,previousDir,previousTag,history,receipt,exe,lifecycle,...extra]=process.argv.slice(2);
if(extra.length || !exe || !receipt || !lifecycle)
  throw Error("Use PUBLIC_PEM SERIAL ASSETS TAG PREVIOUS_DIR PREVIOUS_TAG HISTORY FIELD_RECEIPT STANDARD_EXE LIFECYCLE_DIR");
const git=(...args)=>execFileSync("git",args,{encoding:"utf8"}).trim();
if(!isProductOrigin(git("remote","get-url","origin"))) throw Error("Not the canonical product repository");
const basis=await releaseBaseline(tag,previousDir,previousTag,history), head=git("rev-parse","HEAD");
if(tag!=="v"+JSON.parse(readFileSync("package.json","utf8")).version) throw Error("Release tag/version mismatch");
const base=basis.previousStableTag?git("rev-parse","--verify",basis.previousStableTag+"^{commit}"):null;
if(base) git("merge-base","--is-ancestor",base,head);
if (git("status","--porcelain")) throw Error("Publication requires a clean product checkout");
const sourceCI=readReleaseCI(head,git("rev-parse","HEAD^{tree}"));
const facts=await releaseFacts({key,serial,assets,tag,previousDir,previousTag,history,exe});
const afterUse=verifyLifecycleEvidence(facts,resolve(lifecycle));
const paths=execFileSync("git",base?["diff","--no-renames","--name-only","-z",base,head,"--"]:["ls-tree","-r","--name-only","-z",head],{encoding:"utf8"}).split("\0").filter(Boolean);
const checked=await verifyPublishedNative(paths,head,resolve(receipt),resolve(exe));
console.log(JSON.stringify({release:tag,head,previous:basis.previousStableTag,fieldChecks:checked,sourceCI,releaseTier:facts.releaseTier,...afterUse}));
