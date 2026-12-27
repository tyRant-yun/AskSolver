import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {resolve,extname,sep} from "node:path";
const root=resolve(".artifacts/react-playground-dist");
const port=Number(process.argv[2]??43915);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error("Choose an unprivileged port");
const types={".html":"text/html; charset=utf-8",".css":"text/css",".js":"text/javascript",".json":"application/json",".svg":"image/svg+xml"};
const server=createServer(async(req,res)=>{
  if(req.method!=="GET"&&req.method!=="HEAD"){res.writeHead(405).end();return;}
  const url=new URL(req.url,"http://127.0.0.1");
  const path=resolve(root,"."+decodeURIComponent(url.pathname==="/" ? "/index.html":url.pathname));
  if(!path.startsWith(root+sep)||!types[extname(path)]){res.writeHead(403).end();return;}
  try{const body=await readFile(path);res.writeHead(200,{"content-type":types[extname(path)],"cache-control":"no-store","x-content-type-options":"nosniff"});res.end(req.method==="HEAD"?undefined:body);}catch{res.writeHead(404).end();}
});
server.listen(port,"127.0.0.1",()=>console.log("Fixed read-only prototype: http://127.0.0.1:"+port+"/"));
