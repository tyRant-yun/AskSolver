import {archivePublicationIdentity,managedStudies} from "../../runtime/analysis/managed-studies.ts";
import {join} from "node:path";
import {writeFileSync} from "node:fs";
const [root,id,at]=process.argv.slice(2);
if(!root||!id||!at)throw Error("fixture arguments required");
const book=managedStudies(root,{checkpoint(phase){if(phase===at){writeFileSync(join(root,"last-phase"),phase,{flush:true});process.kill(process.pid,"SIGKILL");}}});
const digest="a".repeat(64);
const receipt={mode:"compact",manifestSha256:digest,gameId:"b".repeat(64),archiveBytes:4,
  board:["2c","3d","4h"],nodes:1,analysisProfile:"fixed-policy-lazy/1"};
book.publishGpu(id,receipt,"fixture",archivePublicationIdentity(join(book.library,id+".rls")));
throw Error("expected abrupt process exit");
