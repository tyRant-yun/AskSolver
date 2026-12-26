// Probe the actual Node shutdown boundary with an accepted, incomplete request.
// No engine or real workspace. Uses a separate disposable directory on every run.
import {spawn} from "node:child_process";
import {randomBytes,randomUUID} from "node:crypto";
import {createInterface} from "node:readline";
import {request} from "node:http";
import {once} from "node:events";
import {join,resolve} from "node:path";
import {cpSync,mkdtempSync,rmSync,mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
import assert from "node:assert/strict";

const app=resolve(process.argv[2]);
const root=mkdtempSync(join(app,"drain-"));
const data=join(root,"dev-workspace");
const name="管道写入 "+randomUUID();
const host="127.0.0.1:32001"; // HTTP Host only. No TCP endpoint.
const secret=()=>randomBytes(32).toString("hex");
async function attempt(previous){
 const pipe=secret(),key=secret();
 const child=spawn(join(app,"node.exe"),["--no-warnings",join(app,"runtime.mjs")],{
   cwd:root,windowsHide:true,stdio:["pipe","pipe","inherit"],
   env:{SystemRoot:process.env.SystemRoot,TEMP:data,TMP:data,LOCALAPPDATA:data,APPDATA:data,USERPROFILE:data}
 });
 const exit=once(child,"exit");
 const lines=createInterface({input:child.stdout});
 const stop=()=>child.stdin.end();
 function call(path,token,body){
  return new Promise((resolve,reject)=>{
    const headers={Host:host,"X-Host-Internal":key,Origin:"http://"+host,Connection:"close"};
    if(body) Object.assign(headers,{"Content-Type":"application/json","Content-Length":Buffer.byteLength(body),"X-Riverline-Session":token});
    const slow=body&&!previous;
    if(slow)headers.Expect="100-continue";
    const req=request({socketPath:"\\\\.\\pipe\\asksolver-go-"+pipe,path,headers,method:body?"POST":"GET"},res=>{
      let text="";
      res.setEncoding("utf8").on("data",s=>text+=s);
      res.on("end",()=>{try{resolve(JSON.parse(text))}catch(e){reject(e)}});
    });
    req.on("error",reject);
    req.setTimeout(5000,()=>req.destroy(Error("timeout")));
    if(!slow){req.end(body);return;}
    req.once("continue",async()=>{
       req.write(body.slice(0,8));
       stop();
       await delay(120);
       req.end(body.slice(8));
    });
    req.flushHeaders();
  });
 }
 try{
   child.stdin.write(JSON.stringify({pipe,key,host})+"\n");
   const [line]=await Promise.race([once(lines,"line"),exit.then(()=>{throw Error("Node exited before ready")})]);
   assert.equal(line,"ready");
   const s=await call("/api/analysis/session");
   const input={workspaceId:s.workspaceId,requestId:randomUUID(),expectedRevision:s.revision,
     ...(previous?{studyId:previous}:{name,input:{draft:{name}}})};
   const result=await call("/api/analysis/call",s.token,JSON.stringify({tool:previous?"real_study_get":"real_study_save",input}));
   assert.ok(result.ok);
   if(previous){assert.equal(result.data.id,previous);assert.equal(result.data.name,name);stop();}
   assert.equal((await exit)[0],0);
   return result.data.id;
 }finally{
   if(!child.stdin.writableEnded)stop();
   await exit;
   lines.close();
 }
}
try{
 mkdirSync(data);
 for(const item of ["components.lock.json","config","engines"])cpSync(join(app,item),join(root,item),{recursive:true});
 const id=await attempt();
 assert.ok(id);
 await attempt(id);
 console.log("Accepted save + stdin EOF + remaining bytes + clean exit + cold reopen verified");
}finally{rmSync(root,{recursive:true,force:true});}
