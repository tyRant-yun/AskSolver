import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { runProductCli } from "../runtime/server.ts";
import { checkBuild } from "./product-delivery.mjs";

const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", windowsHide: true }).trim();
const [file, ...gpu] = process.argv.slice(2);
if (
  !file ||
  (gpu.length && (gpu.length !== 2 || gpu[0] !== "--resident-flop-config"))
)
  throw Error(
    "npm run cpu:preview -- <absolute launch JSON> [--resident-flop-config <absolute GPU JSON>]",
  );
const build = JSON.parse(readFileSync("dist/build.json", "utf8"));
checkBuild(build, git("rev-parse", "HEAD"), git("rev-parse", "HEAD:src"));
if (git("status", "--porcelain"))
  throw Error("Commit changes and rebuild before comparing CPU candidates.");
console.log("产品", build.productCommit, "UI", build.uiTree);
await runProductCli(
  ["--independent-product-config", file, ...gpu],
  false,
  undefined,
  {},
  true,
);
