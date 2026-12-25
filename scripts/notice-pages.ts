import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { observeDeployed, reviewPublication, type Deployed } from "./notice-operator.ts";
import { productionPolicy, type NoticeProductionPolicy } from "../runtime/notice-publication.ts";

const path = "notices/v1/feed.json";
const ref = "refs/heads/gh-pages";
const remote = "https://github.com/tyRant-yun/AskSolver.git";
const sha = /^[a-f0-9]{40}$/;
function git(root: string, args: string[]) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
}
export function checkPagesCommit(root: string, candidate: string, policy: NoticeProductionPolicy, deployed: Deployed, explicitPublication=false, now=Date.now()) {
  if (!sha.test(candidate) || git(root,["rev-parse","--verify",candidate+"^{commit}"]).trim() !== candidate)
    throw Error("Exact committed gh-pages candidate SHA required");
  const actual=git(root,["rev-list","--parents","-n","1",candidate]).trim().split(" ");
  if (actual.length!==2 || actual[0]!==candidate || actual[1]!==deployed.branchHead)
    throw Error("Pages candidate must have the observed official gh-pages tip as its sole parent; re-observe and rebuild, never force push");
  const entry=git(root,["ls-tree","-z",candidate,"--",path]);
  if(entry && !/^100644 blob [a-f0-9]{40}\tnotices\/v1\/feed\.json\0$/.test(entry))
    throw Error("Public notice snapshot must be a regular tracked file, not a link or directory");
  const wire=entry?git(root,["show",candidate+":"+path]):null;
  const proof=reviewPublication(policy,deployed,wire,explicitPublication?"prepare":"ordinary",now);
  return {...proof, candidate, expectedParent:deployed.branchHead, ref, publication:explicitPublication};
}

if (process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename)) {
  const [operation,worktree,candidate,...flags]=process.argv.slice(2);
  if(!["--check","--push"].includes(operation)||!worktree||!candidate||flags.some(x=>x!=="--publish-notice")||flags.length>1)
    throw Error("Use --check|--push GH_PAGES_WORKTREE SHA [--publish-notice]");
  const root=resolve(worktree);
  // Independently re-read official branch and live response immediately before
  // the non-force push. A concurrent differing update is no longer an ancestor
  // of this one-commit candidate, so normal Git rejects it without overwriting.
  const deployed=await observeDeployed(productionPolicy);
  const proof=checkPagesCommit(root,candidate,productionPolicy,deployed,flags.includes("--publish-notice"));
  console.log(JSON.stringify(proof));
  if(operation==="--push"){
    execFileSync("git",["push",remote,candidate+":"+ref],{cwd:root,stdio:"inherit"});
    console.log("Pushed reviewed fast-forward only. Wait for Pages and run verify-notices --readback; push alone is not deployment proof.");
  }
}
