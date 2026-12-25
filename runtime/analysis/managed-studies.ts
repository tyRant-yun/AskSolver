import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  renameSync,
  lstatSync,
  fstatSync,
  writeSync,
  openSync,
  readSync,
  closeSync,
  fsyncSync,
  linkSync,
  unlinkSync,
  type BigIntStats,
} from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { studyDigest } from "../../contracts/solver/offline-study.ts";
import { workbenchQuality } from "../../contracts/study-quality.ts";
export const M = 1024 * 1024,
  cap = 50 * 1024 * M;
export const name = z.string().trim().min(1).max(100);
const receiptSchema = z
  .object({
    archiveBytes: z.number().int().positive(),
    mode: z.enum(["compact", "standard", "full", "s2", "s1"]),
    manifestSha256: studyDigest,
    gameId: studyDigest,
    board: z.array(z.string()),
    nodes: z.number().int().positive(),
  })
  .passthrough();
const fail = (message: string): never => {
  throw Error(message);
};
export function json(file: string) {
  return JSON.parse(readFileSync(file, "utf8"));
}
/** Flush file data before atomic replacement. Node cannot portably fsync an
 * open directory on Windows; file durability is not a power-loss proof of
 * namespace persistence there. POSIX directory flush failures propagate. */
function syncDirectory(path:string) {
  if(process.platform==="win32")return;
  const fd=openSync(path,"r");
  try{fsyncSync(fd);}finally{closeSync(fd);}
}
function hasEntry(path:string){
  try{lstatSync(path);return true;}catch(error){
    if((error as NodeJS.ErrnoException).code==="ENOENT")return false;
    throw error;
  }
}
function durableJson(file:string,obj:unknown,exclusive=false){
  const tmp=file+"."+randomUUID()+".tmp";
  let owned:PublicationIdentity|undefined;
  try{
    writeFileSync(tmp,JSON.stringify(obj),{flag:"wx",flush:true});
    owned=archivePublicationIdentity(tmp);
    if(exclusive)linkSync(tmp,file); // no-clobber even if another writer wins the race
    else{
      if(hasEntry(file)&&!lstatSync(file).isFile())fail("研究记录路径无效");
      renameSync(tmp,file);
    }
    syncDirectory(dirname(file));
  }finally{
    if(owned&&hasEntry(tmp)){
      if(!samePublicationIdentity(tmp,owned))throw Error("Temporary file identity changed");
      unlinkSync(tmp);
    }
  }
}
export function write(file:string,obj:unknown){durableJson(file,obj);}
export function folder(path: string) {
  mkdirSync(path, { recursive: true });
  if (!lstatSync(path).isDirectory()) fail("研究目录无效");
  return path;
}
export function regular(path: string) {
  const s = lstatSync(path);
  if (!s.isFile()) fail("研究文件无效");
  return s.size;
}

// Same-job writer proof is bound to the immutable filesystem object. Rename
// preserves identity/mtime; ctime can legitimately change during rename.
const publicationIdentity = z.strictObject({dev:z.string(),ino:z.string(),size:z.string(),mtimeNs:z.string()});
export type PublicationIdentity=z.infer<typeof publicationIdentity>;
function regularIdentity(st:BigIntStats):PublicationIdentity {
  if(!st.isFile())throw Error("Archive publication source is not a regular file");
  return {dev:String(st.dev),ino:String(st.ino),size:String(st.size),mtimeNs:String(st.mtimeNs)};
}
export function archivePublicationIdentity(path:string):PublicationIdentity {
  return regularIdentity(lstatSync(path,{bigint:true}));
}
function handleIdentity(fd:number){return regularIdentity(fstatSync(fd,{bigint:true}));}
function samePublicationIdentity(path:string,expected:PublicationIdentity){
  return JSON.stringify(archivePublicationIdentity(path))===JSON.stringify(expected);
}
// Retained CPU sources count against the library quota.
export function managedLibraryBytes(library:string){
  function frozen(path:string,depth:number):number{
    let total=0;
    for(const child of readdirSync(path,{withFileTypes:true})){
      const name=join(path,child.name);
      if(child.isFile())total+=regular(name);
      else if(child.isDirectory()&&depth===0&&child.name==="plan")total+=frozen(name,1);
      else throw Error("Unexpected frozen policy directory entry");
    }
    return total;
  }
  return readdirSync(library,{withFileTypes:true}).reduce((sum,entry)=>{
    const path=join(library,entry.name);
    if(entry.isFile())return sum+regular(path);
    if(entry.isDirectory()&&/^\.cpu-frozen-[A-Za-z0-9_-]{1,80}$/.test(entry.name))return sum+frozen(path,0);
    throw Error("Unexpected managed library entry");
  },0);
}
// Both files share the claimed manifest. The incoming file was authenticated
// by the worker before publication. A size match alone does not authenticate
// the existing copy; compare in bounded chunks only on duplicate import.
function sameBytes(a:string,b:string,size:number){
  const leftIdentity=archivePublicationIdentity(a),rightIdentity=archivePublicationIdentity(b);
  if(Number(leftIdentity.size)!==size||Number(rightIdentity.size)!==size)return false;
  const left=openSync(a,"r");
  try{
    if(!isDeepStrictEqual(handleIdentity(left),leftIdentity))return false;
    const right=openSync(b,"r");
    try{
      if(!isDeepStrictEqual(handleIdentity(right),rightIdentity))return false;
      const x=Buffer.allocUnsafe(1024*1024),y=Buffer.allocUnsafe(x.length);
      for(let offset=0;offset<size;){
        const count=Math.min(x.length,size-offset);
        if(readSync(left,x,0,count,offset)!==count||readSync(right,y,0,count,offset)!==count||
          !x.subarray(0,count).equals(y.subarray(0,count)))return false;
        offset+=count;
      }
      return isDeepStrictEqual(handleIdentity(left),leftIdentity)&&isDeepStrictEqual(handleIdentity(right),rightIdentity)&&
        samePublicationIdentity(a,leftIdentity)&&samePublicationIdentity(b,rightIdentity);
    }finally{closeSync(right);}
  }finally{closeSync(left);}
}

type PublicationCheckpoint="after-journal"|"after-archive"|"after-catalog"|"after-commit-marker";
type PublicationOptions={checkpoint?:(phase:PublicationCheckpoint)=>void};
export function managedStudies(data:string,options:PublicationOptions={}) {
  const home = folder(join(data, "research")),
    library = folder(join(home, "library"));
  const workspace = folder(join(home, "workspace"));
  const catalog = join(home, "catalog.json"),
    exportsDir = folder(join(home, "exports"));
  type Entry = {
    title: string;
    created: string;
    trash?: boolean;
    receipt: z.infer<typeof receiptSchema>;
  };
  const records = new Map<string, Entry>();
  if (existsSync(catalog)) {
    const rows = z
      .array(
        z.object({
          title: name,
          created: z.string(),
          trash: z.boolean().optional(),
          receipt: receiptSchema,
        }),
      )
      .parse(json(catalog));
    for (const row of rows) records.set(row.receipt.manifestSha256, row);
  }
  let revision = randomUUID();
  const persist = () => {
    write(catalog, [...records.values()]);
    revision = randomUUID();
  };
  const file = (id: string) => join(library, studyDigest.parse(id) + ".rls");
  const status = (r: Entry) => {
    try {
      return regular(file(r.receipt.manifestSha256)) === r.receipt.archiveBytes;
    } catch {
      return false;
    }
  };
  const bookmark = (key: string) =>
    join(workspace, studyDigest.parse(key) + ".json");
  const position = (key: string) => {
    try {
      return z
        .string()
        .regex(/^\d+(\.\d+){0,95}$/)
        .parse(json(bookmark(key)).path);
    } catch {
      return "";
    }
  };
  const list=()=>{
    const unfinished=pendingKey();
    return {revision,home,cap,entries:[...records.values()].map(r=>{
      const pending=r.receipt.manifestSha256===unfinished;
      return {...r,path:position(r.receipt.manifestSha256),available:status(r)&&!pending,
        ...(pending?{publicationPending:true}:{})};
    }).reverse()};
  };
  function publish(temp:string,raw:unknown,title:string,expected?:string){
    ensureWritable();
    const receipt=receiptSchema.parse(raw),key=receipt.manifestSha256;
    if(expected&&key!==expected)fail("研究摘要不匹配");
    const identity=archivePublicationIdentity(temp);
    if(Number(identity.size)!==receipt.archiveBytes)fail("档案大小不符");
    const before=records.get(key),target=file(key);
    if(before&&status(before)&&sameBytes(target,temp,receipt.archiveBytes)){
      if(before.trash){
        records.set(key,{...before,trash:false});
        try{persist();}catch(e){records.set(key,before);throw e;}
      }
      return receipt;
    }
    // Compatibility-only import: retain a known damaged regular copy in
    // quarantine. A dangling leaf is an existing entry, and promotion must
    // remain exclusive even if a new item appeared after our checks.
    if(hasEntry(target)){
      if(!before)fail("档案已存在，请先检查原档");
      const damaged=archivePublicationIdentity(target);
      const quarantined=join(folder(join(home,"quarantine")),key+"-"+randomUUID()+".rls");
      flushArchive(target,damaged);
      linkSync(target,quarantined);
      assertIdentity(quarantined,damaged);
      syncDirectory(dirname(quarantined));
      assertIdentity(target,damaged);
      unlinkSync(target);
      syncDirectory(library);
    }
    flushArchive(temp,identity);
    linkSync(temp,target);
    assertIdentity(target,identity);
    syncDirectory(library);
    records.set(key,before?{...before,trash:false,receipt}:{title,created:new Date().toISOString(),receipt});
    try{persist();}catch(error){
      if(before)records.set(key,before);else records.delete(key);
      // The target/catalog/quarantine may already be visible. Preserve bytes
      // instead of attempting an unconditional reversal over a new entry.
      throw error;
    }
    if(temp!==target){assertIdentity(temp,identity);unlinkSync(temp);syncDirectory(dirname(temp));}
    return receipt;
  }
  // One durable write-ahead transaction owns the same-library publication.
  // An interrupted process never promotes an archive on size or journal text
  // alone. Recovery needs a trusted host's independent archive authentication.
  const pending=join(home,"gpu-publish.json");
  const journal=z.object({
    format:z.literal("asksolver-publication/2").optional(),
    id:z.string().uuid(),receipt:receiptSchema,title:name,
    identity:publicationIdentity.optional(),
    committedIdentity:publicationIdentity.optional(),
  });
  type Journal=z.infer<typeof journal>;
  let recovering=false;
  function readJournal():Journal{
    if(!lstatSync(pending).isFile())fail("研究登记恢复记录无效");
    return journal.parse(json(pending));
  }
  function pendingKey(){
    if(!hasEntry(pending))return undefined;
    try{return readJournal().receipt.manifestSha256;}
    catch{return undefined;} // unknown journal does not arbitrarily hide unrelated studies
  }
  function publicationPending(key:string){return pendingKey()===key;}
  function requireIdentity(row:Journal):PublicationIdentity{
    return row.identity??fail("旧研究登记缺少可信文件身份，需保留原档并人工重新校验");
  }
  function assertIdentity(path:string,identity:PublicationIdentity){
    if(!samePublicationIdentity(path,identity))fail("研究档已变化，需重新校验");
  }
  function flushArchive(path:string,identity:PublicationIdentity){
    assertIdentity(path,identity);
    const fd=openSync(path,"r+");
    try{fsyncSync(fd);}finally{closeSync(fd);}
    assertIdentity(path,identity);
  }
  function pendingPublication(){
    if(!hasEntry(pending))return undefined;
    const row=readJournal(),identity=requireIdentity(row);
    const temp=join(library,row.id+".rls"),target=file(row.receipt.manifestSha256);
    const archive=row.committedIdentity?target:hasEntry(temp)?temp:target;
    const expected=row.committedIdentity??identity;
    assertIdentity(archive,expected);
    if(regular(archive)!==row.receipt.archiveBytes)fail("研究档大小不符");
    return {id:row.id,archive,manifestSha256:row.receipt.manifestSha256,receipt:row.receipt,identity:expected};
  }
  function assertCurrentJournal(row:Journal){
    if(!isDeepStrictEqual(readJournal(),row))fail("研究档登记恢复证据已变化");
  }
  function finishPublication(row:Journal){
    assertCurrentJournal(row);
    const identity=requireIdentity(row),key=row.receipt.manifestSha256;
    const temp=join(library,row.id+".rls"),target=file(key);
    const before=records.get(key);
    const hasTemp=hasEntry(temp);
    let registeredDuplicate=false;
    if(hasTemp)flushArchive(temp,identity);
    if(row.committedIdentity){
      assertIdentity(target,row.committedIdentity);
      registeredDuplicate=!!(before&&status(before));
    }else if(hasEntry(target)){
      // Before a crash, link may have succeeded already. A separately known
      // registered duplicate is accepted only after exact bytes match.
      const same=samePublicationIdentity(target,identity);
      registeredDuplicate=!!(before&&status(before)&&(same||(hasTemp&&sameBytes(target,temp,row.receipt.archiveBytes))));
      if(!same&&!registeredDuplicate)fail("研究档已存在或冲突，请保留原档");
    }else{
      if(!hasTemp)fail("研究档恢复失败，缺少原始档案");
      // Atomic no-clobber publication. The hard link leaves the exact source
      // present until catalog acknowledgement; unsupported filesystems fail
      // closed rather than replacing a newly appeared target.
      linkSync(temp,target);
      syncDirectory(library);
    }
    const targetIdentity=archivePublicationIdentity(target);
    if(regular(target)!==row.receipt.archiveBytes)fail("研究档大小不符");
    flushArchive(target,targetIdentity);
    syncDirectory(library);
    options.checkpoint?.("after-archive");
    const preserveSource=registeredDuplicate&&row.receipt.publicationOrigin==="policy-import/1"&&before&&
      before.receipt.gameId===row.receipt.gameId&&before.receipt.nodes===row.receipt.nodes&&
      before.receipt.archiveBytes===row.receipt.archiveBytes&&isDeepStrictEqual(before.receipt.board,row.receipt.board);
    const entry:Entry=before
      ? {...before,trash:false,receipt:preserveSource?before.receipt:row.receipt}
      : {title:row.title,created:new Date().toISOString(),receipt:row.receipt};
    records.set(key,entry);
    try{
      persist();
      const onDisk=z.array(z.object({title:name,created:z.string(),trash:z.boolean().optional(),receipt:receiptSchema})).parse(json(catalog));
      const matches=onDisk.filter(r=>r.receipt.manifestSha256===key);
      if(matches.length!==1||!isDeepStrictEqual(matches[0],entry))
        fail("研究档登记回读失败");
    }catch(error){
      if(before)records.set(key,before);else records.delete(key);
      // Archive or catalog might have become visible. Never roll back the
      // namespace blindly after a rename/flush failure; retain the journal.
      throw error;
    }
    options.checkpoint?.("after-catalog");
    assertIdentity(target,targetIdentity);
    assertCurrentJournal(row);
    const committed=journal.parse({...row,format:"asksolver-publication/2",committedIdentity:targetIdentity});
    durableJson(pending,committed);
    options.checkpoint?.("after-commit-marker");
    if(hasEntry(temp)){
      assertIdentity(temp,identity); // only unlink our own file name/object
      unlinkSync(temp);
      syncDirectory(library);
    }
    assertIdentity(target,targetIdentity);
    assertCurrentJournal(committed);
    unlinkSync(pending);
    syncDirectory(home);
    return entry.receipt;
  }
  async function recoverAuthenticatedPublication(authenticate:(p:NonNullable<ReturnType<typeof pendingPublication>>)=>Promise<PublicationIdentity>){
    if(recovering)fail("研究档登记恢复正在运行");
    const info=pendingPublication();
    if(!info)return;
    const raw=readFileSync(pending,"utf8"),row=journal.parse(JSON.parse(raw));
    recovering=true;
    try{
      // authenticate must be a trusted host's actual full byte/semantic
      // decoder plus root identity check, never a caller-supplied HTTP proof.
      const verified=publicationIdentity.parse(await authenticate(info));
      if(JSON.stringify(verified)!==JSON.stringify(info.identity)||
         readFileSync(pending,"utf8")!==raw)fail("研究档登记恢复证据已变化");
      assertIdentity(info.archive,verified);
      return finishPublication(row);
    }finally{recovering=false;}
  }

  // Reads remain available; no new expensive writer can start behind an
  // unresolved journal. The host must authenticate it before resuming.
  function ensureWritable(){
    if(hasEntry(pending)||recovering)fail("研究档登记恢复失败，请保留原档与恢复记录");
  }
  function ownsPublication(id:string){
    if(!hasEntry(pending))return false;
    try{return readJournal().id===id;}
    catch{return true;} // uncertain ownership: preserve, never discard
  }
  /** Export copies the exact opened regular object, then authenticates those
   * exact copied bytes with the real host before exclusive publication.
   * The receipt is the last completion marker; no value replay. */
  async function exportAuthenticated(key:string,authenticate:(p:{archive:string;manifestSha256:string;receipt:Entry["receipt"];identity:PublicationIdentity})=>Promise<PublicationIdentity>){
    const id=studyDigest.parse(key),row=records.get(id);
    if(!row||row.trash||!status(row))throw Error("研究档不可用，无法导出");
    ensureWritable();
    const archive=file(id),identity=archivePublicationIdentity(archive);
    assertIdentity(archive,identity);
    if(!lstatSync(exportsDir).isDirectory())fail("导出目录无效");
    const dir=join(exportsDir,randomUUID());
    mkdirSync(dir); // exclusive, never reuse or delete an unknown directory
    const partial=join(dir,"study.rls.partial"),target=join(dir,"study.rls");
    const input=openSync(archive,"r");
    try{
      if(!isDeepStrictEqual(handleIdentity(input),identity))fail("导出研究身份已变化");
      const output=openSync(partial,"wx");
      let copied:PublicationIdentity;
      try{
        const size=Number(identity.size),buffer=Buffer.allocUnsafe(1024*1024);
        for(let offset=0;offset<size;){
          const count=Math.min(buffer.length,size-offset);
          if(readSync(input,buffer,0,count,offset)!==count)fail("导出研究档不完整");
          for(let written=0;written<count;){
            const n=writeSync(output,buffer,written,count-written,offset+written);
            if(n<=0)fail("导出写入失败");
            written+=n;
          }
          offset+=count;
        }
        fsyncSync(output);
        copied=handleIdentity(output);
        if(Number(copied.size)!==size||!isDeepStrictEqual(handleIdentity(input),identity))
          fail("导出研究身份已变化");
      }finally{closeSync(output);}
      assertIdentity(archive,identity);
      ensureWritable();
      assertIdentity(partial,copied);
      const verified=await authenticate({archive:partial,manifestSha256:id,receipt:row.receipt,identity:copied});
      if(!isDeepStrictEqual(verified,copied)||!isDeepStrictEqual(records.get(id),row))
        fail("导出研究身份已变化");
      assertIdentity(archive,identity);
      assertIdentity(partial,copied);
      ensureWritable();
      linkSync(partial,target);
      assertIdentity(target,copied);
      syncDirectory(dir);
      assertIdentity(partial,copied);
      unlinkSync(partial);
      assertIdentity(archive,identity);
      durableJson(join(dir,"receipt.json"),{...row.receipt,title:row.title},true);
      syncDirectory(exportsDir);
      return {path:dir};
    }finally{closeSync(input);}
    // A failed copy has no completion receipt. Preserve the isolated
    // incomplete directory rather than recursively removing possible entries.
  }
  function manage(r: {
    action: string;
    key?: unknown;
    path?: unknown;
    name?: unknown;
  }) {
    const id = studyDigest.parse(r.key),
      row = records.get(id);
    if (!row) throw Error("未找到研究");
    if (r.action === "position") {
      if (row.trash) fail("研究已移至回收站");
      const path = z
        .string()
        .max(400)
        .regex(/^(\d+(\.\d+){0,95})?$/)
        .parse(r.path);
      write(bookmark(id), { path });
      return { path };
    }
    if (r.action === "export") fail("导出需要已认证研究读取器");
    if (r.action === "rename")
      records.set(id, { ...row, title: name.parse(r.name) });
    else if (r.action === "trash" || r.action === "restore")
      records.set(id, { ...row, trash: r.action === "trash" });
    else fail("未知操作");
    try {
      persist();
    } catch (e) {
      records.set(id, row);
      throw e;
    }
    return list();
  }
  return {
    home,
    library,
    revision: () => revision,
    list,
    publish,
    ensureWritable,
    ownsPublication,
    pendingPublication,
    recoverAuthenticatedPublication,
    publishGpu(id:string,raw:unknown,title:string,expectedIdentity?:PublicationIdentity){
      ensureWritable();
      const receipt=receiptSchema.parse(raw);
      const temp=join(library,z.string().uuid().parse(id)+".rls");
      // The strategy producer must bind the exact file observed during its
      // actual readback. Old callers are kept only while their writers retire.
      if(receipt.analysisProfile==="fixed-policy-lazy/1"&&!expectedIdentity)
        fail("研究档缺少已认证文件身份");
      const identity=archivePublicationIdentity(temp);
      if(expectedIdentity&&JSON.stringify(identity)!==JSON.stringify(expectedIdentity))fail("研究档已变化，需重新校验");
      if(regular(temp)!==receipt.archiveBytes)fail("档案大小不符");
      flushArchive(temp,identity);
      const row=journal.parse({format:"asksolver-publication/2",id,receipt,title,identity});
      durableJson(pending,row,true);
      options.checkpoint?.("after-journal");
      return finishPublication(row);
    },
    manage,
    exportAuthenticated,
    workbenchQuality(id: string, gameId: string, rootPotBb: number,
      recorded?: { halfCbb?: number | null; targetCbb?: number | null }) {
      const entry = records.get(id);
      const receipt = entry && !entry.trash && entry.receipt.gameId === gameId && status(entry)
        ? entry.receipt
        : undefined;
      return workbenchQuality(receipt, rootPotBb, recorded);
    },
    assessment(id: string) {
      const entry = records.get(id);
      if (!entry || entry.trash) return null;
      // Project only known desktop quality fields. Never expose catalog paths.
      const info = entry.receipt;
      if (typeof info.targetMet !== "boolean" && typeof info.halfCbb !== "number") return null;
      return {
        targetMet: typeof info.targetMet === "boolean" ? info.targetMet : null,
        audited: info.audited === true,
        scoreSource: info.scoreSource === "physical" || info.scoreSource === "training" ? info.scoreSource : null,
        halfCbb: typeof info.halfCbb === "number" ? info.halfCbb : null,
        targetCbb: typeof info.targetCbb === "number" ? info.targetCbb : null,
        rounds: typeof info.rounds === "number" ? info.rounds : null,
      };
    },
    find(key: string) {
      const id = key.replace(/^study-/, ""),
        entry = records.get(id);
      if (!entry) return;
      if (entry.trash) fail("研究已移至回收站");
      if(publicationPending(id))fail("研究档登记恢复待认证");
      return { archive: file(id), digest: id, label: entry.title,
        ...(entry.receipt.analysisProfile === "fixed-policy-lazy/1" ? {analysisProfile:"fixed-policy-lazy/1" as const} : {}) };
    },
  };
}
