import { copyFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { verifyCoachArtwork } from "../../source-license.mjs";

const json = (path) => JSON.parse(readFileSync(path,"utf8"));

// Use only dependencies of this UI and Node bundle. The old distribution also
// contained a separate CLI, an unrelated launcher and a different UI build.
export function solverNotices() {
  const packages = new Set();
  function record(source) {
    const name = resolve(source.replace(/^\0/,"").split("?")[0]).replaceAll("\\","/");
    const start = name.lastIndexOf("/node_modules/");
    if (start < 0) return;
    const prefix = name.slice(0,start+14);
    const parts = name.slice(prefix.length).split("/");
    const dir = prefix + parts.slice(0,parts[0].startsWith("@") ? 2 : 1).join("/");
    if (existsSync(join(dir,"package.json"))) packages.add(dir);
  }
  const plugin = {
    name:"solver-product-notices",
    generateBundle(_,bundle) {
      for (const item of Object.values(bundle))
        if (item.type==="chunk") Object.keys(item.modules).forEach(record);
    },
  };
  function finish(root,out,node,build,solver) {
    Object.keys(node.metafile.inputs).forEach(record);
    const write = (name,data) => writeFileSync(join(out,name),data,{flag:"wx"});
    const locked=json(join(root,"package-lock.json")).packages;
    const entries = [...packages].map(dir=>{
      const pkg=json(join(dir,"package.json"));
      if(locked["node_modules/"+pkg.name]?.version!==pkg.version)
        throw Error("Unpinned bundled JS package: "+pkg.name);
      const names=readdirSync(dir).filter(n=>/^(license|licence|licensing|notice|copying)(\.|$)/i.test(n)).sort();
      if (!names.length) throw Error("Missing JS notices for "+pkg.name);
      return {package:pkg.name,version:pkg.version,license:pkg.license,
        text:names.map(n=>n+"\n"+readFileSync(join(dir,n),"utf8").trim()).join("\n\n")};
    }).sort((a,b)=>a.package.localeCompare(b.package));
    for(const dep of ["react","react-dom","zod"])
      if(!entries.some(e=>e.package===dep))throw Error("Incomplete bundle inventory: "+dep);
    write("JAVASCRIPT-NOTICES.txt",entries.map(e=>"=== "+e.package+" "+e.version+" ===\n"+e.text).join("\n\n"));
    write("javascript-components.json",JSON.stringify(entries.map(({text,...meta})=>meta),null,2));
    for(const name of ["LICENSE","LICENSE-SCOPE.md"])copyFileSync(join(root,name),join(out,name));
    verifyCoachArtwork(out,root);
    const lock=json(join(out,"components.lock.json"));
    const bot=lock.components.bot;
    const sources = new Map([
      ["Product, UI, service, Go host and build scripts",["https://github.com/tyRant-yun/AskSolver",build.productCommit]],
      ["Frozen compatibility files and distribution seed",["https://github.com/tyRant-yun/AskSolver",solver.origin]],
      [solver.paired ? "Compact CPU, Resident CUDA, kernels, Study and paired NodeLock" : "Compact CPU, Resident CUDA, kernels and Study",["https://github.com/tyRant-yun/AskSolver-Core",solver.resident.sourceCommit]],
    ]);
    if(!bot?.commit)throw Error("Missing bot provenance");
    if(!solver.sixmax?.embeddedPythonProbe || solver.sixmax.commit!==lock.components.sixmax.commit)
      throw Error("Missing desktop six-max provenance");
    const cpu=lock.components.solver;
    if(cpu?.commit!==solver.postflop.sourceCommit)throw Error("Missing postflop reader provenance");
    sources.set("Postflop compatibility and starter reader",[cpu.repository,cpu.commit]);
    for(const [name,info] of Object.entries(lock.components)){
      if(name!=="solver")sources.set("Product snapshot origin "+name,[info.repository,info.commit]);
    }
    const lines=["# AskSolver 对应源代码 / Corresponding Source","",
      "First-party software is licensed under AGPL-3.0-or-later. See LICENSE and LICENSE-SCOPE.md.",
      "The product revision contains package-lock.json, components.lock.json, desktop/go/host/build.mjs and the native window build scripts.",
      "Use the exact revisions below. Snapshot metadata does not indicate that optional strategy packages are installed.",""];
    for(const [label,[repo,revision]] of sources){
      if(!/^https:\/\/github\.com\/tyRant-yun\/AskSolver(?:-Core|-Bot)?$/.test(repo)||!/^[0-9a-f]{40}$/.test(revision))
        throw Error("Invalid source identity for "+label);
      lines.push("- "+label+" — "+repo+"/tree/"+revision,"  "+repo+"/archive/"+revision+".zip","");
    }
    lines.push("The matching postflop source and notices are in native/postflop-source.zip (engines/postflop/THIRD_PARTY.md).",
      "Six-max practice opponent "+solver.sixmax.id+" is included. See "+solver.sixmax.notice+" for the scoped data permission and original file hashes.",
      "Bundled JS notices are in JAVASCRIPT-NOTICES.txt. See NODE-LICENSE.txt and compact/python for Node, Python, PokerKit and numerical dependency notices.",
      "NVIDIA drivers are not distributed. Window component notices accompany the native window.");
    write("CORRESPONDING-SOURCE.md",lines.join("\n")+"\n");
    return entries.length;
  }
  return {plugin,finish};
}
