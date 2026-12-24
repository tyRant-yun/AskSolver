import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {packagedInstallGuide} from "../../desktop/install-guide-version.mjs";

test("bundle install guide follows the actual package, not the last public download",()=>{
  const read=(path)=>readFileSync(new URL("../../"+path,import.meta.url),"utf8");
  const guide=read("INSTALL-AGENT.md");
  const version=JSON.parse(read("package.json")).version;
  const lock=JSON.parse(read("package-lock.json"));
  assert.equal(lock.version,version);
  assert.equal(lock.packages[""].version,version);
  const tagGuide = "https://github.com/tyRant-yun/AskSolver/blob/v"+version+"/INSTALL-AGENT.md";
  assert(guide.includes(tagGuide),"release tag must contain the same-version guide users copy");
  const rendered=packagedInstallGuide(guide,version);
  assert.equal(rendered,guide,"published tag and bundled installation instructions must resolve to the same version");
  assert(rendered.includes("releases/tag/v"+version));
  for(const file of [`AskSolver-${version}-win-x64.exe`,`AskSolver-${version}-win-x64-offline.exe`,`asksolver-research-${version}.zip`])
    assert(rendered.includes(file));
  assert(rendered.includes("v0.2.2"));
  assert.throws(()=>packagedInstallGuide("",version));
  assert.throws(()=>packagedInstallGuide(guide,"wrong"));
});
