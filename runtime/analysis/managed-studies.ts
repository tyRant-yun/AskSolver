import { open } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  rmdirSync,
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
import { setImmediate as yieldToHost } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { studyDigest } from "../../contracts/solver/offline-study.ts";
import { workbenchQuality } from "../../contracts/study-quality.ts";
import { assertFits } from "../desktop-import.ts";
import { volumeSpace } from "../volume-space.ts";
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
export const importConflict = "研究档目标冲突，请保留原档并检查研究库";
export const importTrashed = "研究档已在回收站，请先还原后重试";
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
type JournalReplacement = { previous: PublicationIdentity; verify: () => void };

// Windows can persistently reject replacement of a journal created with an
// exclusive link after its first name is unlinked. Pin the original under a
// second name for exactly one atomic retry. Never delete the journal first.
function replaceLinkedJournal(file:string,tmp:string,owned:PublicationIdentity,guard:JournalReplacement){
  const backup=file+"."+randomUUID()+".link";
  const unchanged=(path:string,expected:PublicationIdentity)=>{
    if(!samePublicationIdentity(path,expected))fail("研究档登记恢复证据已变化");
  };
  unchanged(file,guard.previous);
  linkSync(file,backup);
  try{
    unchanged(backup,guard.previous);
    unchanged(tmp,owned);
    unchanged(file,guard.previous);
    guard.verify();
    renameSync(tmp,file);
  }finally{
    unchanged(backup,guard.previous);
    unlinkSync(backup);
  }
}
function durableJson(file:string,obj:unknown,mode?:"exclusive"|JournalReplacement){
  const tmp=file+"."+randomUUID()+".tmp";
  let owned:PublicationIdentity|undefined;
  try{
    writeFileSync(tmp,JSON.stringify(obj),{flag:"wx",flush:true});
    owned=archivePublicationIdentity(tmp);
    if(mode==="exclusive")linkSync(tmp,file); // no-clobber even if another writer wins the race
    else{
      if(hasEntry(file)&&!lstatSync(file).isFile())fail("研究记录路径无效");
      try{renameSync(tmp,file);}catch(error){
        if(!mode || process.platform!=="win32" || !(error instanceof Error) ||
          !("code" in error) || error.code!=="EPERM")throw error;
        replaceLinkedJournal(file,tmp,owned,mode);
      }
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
function checkExportDirectory(path: string, expected: BigIntStats) {
  const current = lstatSync(path, { bigint: true });
  if (!current.isDirectory() || current.dev !== expected.dev || current.ino !== expected.ino)
    fail("导出目录已变化");
}
function singleExportCopy(path: string, expected: PublicationIdentity) {
  const current = lstatSync(path, { bigint: true });
  return current.nlink === 1n && isDeepStrictEqual(regularIdentity(current), expected);
}
/** Receive into an exclusively owned file. Before the upload completes there
 * is no publication journal, so the still-open handle is our ownership proof. */
export async function receiveStudyUpload(
  path: string,
  input: AsyncIterable<Uint8Array> | ((empty: PublicationIdentity) => Promise<void>),
  size: number,
) {
  const file = await open(path, "wx");
  try {
    if (typeof input === "function") await input(handleIdentity(file.fd));
    else await file.writeFile(input);
    const identity = handleIdentity(file.fd);
    if (Number(identity.size) !== size) throw Error("导入文件不完整");
    if (!samePublicationIdentity(path, identity)) throw Error("导入文件已变化");
    return identity;
  } catch (error) {
    try {
      if (samePublicationIdentity(path, handleIdentity(file.fd))) unlinkSync(path);
    } catch { /* Preserve an unknown or replaced path and the original error. */ }
    throw error;
  } finally {
    await file.close();
  }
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
function sameBytes(a:string,b:string,size:number,region?:{start:number;end:number}){
  const leftIdentity=archivePublicationIdentity(a),rightIdentity=archivePublicationIdentity(b);
  if(Number(leftIdentity.size)!==size||(!region&&Number(rightIdentity.size)!==size))return false;
  const start=region?.start??0,end=region?.end??size;
  if(start<0||end<=start||end>size||end>Number(rightIdentity.size))return false;
  const left=openSync(a,"r");
  try{
    if(!isDeepStrictEqual(handleIdentity(left),leftIdentity))return false;
    const right=openSync(b,"r");
    try{
      if(!isDeepStrictEqual(handleIdentity(right),rightIdentity))return false;
      const x=Buffer.allocUnsafe(Math.min(1024*1024,end-start)),y=Buffer.allocUnsafe(x.length);
      for(let offset=start;offset<end;){
        const count=Math.min(x.length,end-offset);
        if(readSync(left,x,0,count,offset)!==count||readSync(right,y,0,count,offset)!==count)
          fail("研究档读取不完整，需重新校验");
        if(!x.subarray(0,count).equals(y.subarray(0,count)))return false;
        offset+=count;
      }
      return isDeepStrictEqual(handleIdentity(left),leftIdentity)&&isDeepStrictEqual(handleIdentity(right),rightIdentity)&&
        samePublicationIdentity(a,leftIdentity)&&samePublicationIdentity(b,rightIdentity);
    }finally{closeSync(right);}
  }finally{closeSync(left);}
}

type PublicationCheckpoint="after-journal"|"after-archive"|"after-catalog"|"after-repair-unlink"|"after-public-link"|"after-commit-marker"|"after-source-unlink";
type PublicationOptions={checkpoint?:(phase:PublicationCheckpoint)=>void};
export function managedStudies(data:string,options:PublicationOptions={}) {
  const home = folder(join(data, "research")),
    library = folder(join(home, "library"));
  const roots = [home, library].map(path => ({ path, initial: lstatSync(path, { bigint: true }) }));
  function checkRoots() {
    for (const { path, initial } of roots) {
      const now = lstatSync(path, { bigint: true });
      if (!now.isDirectory() || now.dev !== initial.dev || now.ino !== initial.ino) fail(importConflict);
    }
  }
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
  const readCatalog=()=>{
    if(!lstatSync(catalog).isFile())fail("研究目录记录无效");
    return z.array(z.object({
      title:name,created:z.string(),trash:z.boolean().optional(),receipt:receiptSchema,
    })).parse(json(catalog));
  };
  if (existsSync(catalog)) {
    const rows=readCatalog();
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
    const unfinished=pendingKeys();
    return {revision,home,cap,entries:[...records.values()].map(r=>{
      const pending=unfinished.has(r.receipt.manifestSha256);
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
  // v0.3.8 automatically replays gpu-publish.json using rename semantics.
  // Never give that reader a v2 link pair: it would block every later write.
  const pending=join(home,"publication-v2.json");
  const legacy=join(home,"gpu-publish.json");
  const journals=()=>[pending,legacy].filter(hasEntry);
  const stagingPath=(id:string)=>join(home,"publication-"+id+".rls");
  const journal=z.object({
    format:z.literal("asksolver-publication/2").optional(),
    id:z.string().uuid(),receipt:receiptSchema,title:name,
    identity:publicationIdentity.optional(),
    committedIdentity:publicationIdentity.optional(),
    damagedIdentity:publicationIdentity.optional(),
  });
  type Journal=z.infer<typeof journal>;
  let recovering=false;
  function readJournal(path:string){
    if(!lstatSync(path).isFile())fail("研究登记恢复记录无效");
    const raw=readFileSync(path,"utf8");
    return {raw,row:journal.parse(JSON.parse(raw))};
  }
  function pendingKeys(){
    const keys=new Set<string>();
    for(const path of journals()){
      try{keys.add(readJournal(path).row.receipt.manifestSha256);}
      catch{} // An unreadable journal blocks writes, not unrelated reads.
    }
    return keys;
  }
  function publicationPending(key:string){return pendingKeys().has(key);}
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
  function publicationInfo(row:Journal){
    const identity=requireIdentity(row);
    const temp=join(library,row.id+".rls"),target=file(row.receipt.manifestSha256);
    const staged=stagingPath(row.id);
    const archive=row.committedIdentity?target:hasEntry(temp)?temp:hasEntry(staged)?staged:target;
    const expected=row.committedIdentity??identity;
    assertIdentity(archive,expected);
    if(regular(archive)!==row.receipt.archiveBytes)fail("研究档大小不符");
    return {id:row.id,archive,manifestSha256:row.receipt.manifestSha256,receipt:row.receipt,identity:expected};
  }
  function pendingPublication(){
    const [path]=journals();
    return path?publicationInfo(readJournal(path).row):undefined;
  }
  function assertCurrentJournal(row:Journal){
    if(!isDeepStrictEqual(readJournal(pending).row,row))fail("研究档登记恢复证据已变化");
  }
  // A verified legacy transaction must also leave the old slot before
  // creating a second archive name. Link first so interruption never loses
  // the journal. Distinct journals belong to separate jobs across rollback.
  function isolateJournal(path:string,raw:string){
    if(path===legacy)linkSync(legacy,pending);
    if(readJournal(pending).raw!==raw)fail("研究档登记恢复证据已变化");
    if(!hasEntry(legacy)||!lstatSync(legacy).isFile())return;
    const identity=archivePublicationIdentity(pending);
    if(identity.ino!=="0"&&samePublicationIdentity(legacy,identity)){
      syncDirectory(home);
      unlinkSync(legacy);
      syncDirectory(home);
    }else if(path===legacy)fail("研究档登记恢复证据已变化");
  }
  // Only the registered receipt, never the renderer's digest or the fast
  // shelf availability check, can establish which original must be retained.
  function registeredReceipt(key:string){
    checkRoots();
    const before=records.get(key);
    if(!before)return;
    if(before.trash)fail(importTrashed);
    const saved=readCatalog().filter(item=>item.receipt.manifestSha256===key);
    if(saved.length!==1||!isDeepStrictEqual(saved[0],before))fail(importConflict);
    return before.receipt;
  }
  function checkImportRecord(row:Journal,before:Entry){
    const old=before.receipt,next=row.receipt;
    if(registeredReceipt(next.manifestSha256)!==old)fail(importConflict);
    if(next.publicationOrigin!=="policy-import/1"||next.analysisProfile!=="fixed-policy-lazy/1"||
       old.analysisProfile!==next.analysisProfile||old.mode!==next.mode||old.gameId!==next.gameId||
       old.nodes!==next.nodes||old.archiveBytes!==next.archiveBytes||!isDeepStrictEqual(old.board,next.board))
      fail(importConflict);
    if(old.publicationOrigin==="policy-import/1"&&
       !isDeepStrictEqual({...old,jobId:undefined},{...next,jobId:undefined}))fail(importConflict);
  }
  const quarantinePath=(row:Journal)=>join(folder(join(home,"quarantine")),row.receipt.manifestSha256+"-"+row.id+".rls");
  function relatedPolicy(target:string,temp:string,extent:number,size:number){
    // Match the authenticated S3 footer, the whole body if only its footer
    // is torn, or every retained byte of a truncated prefix including magic.
    return extent<size
      ? extent>=8&&sameBytes(target,temp,extent,{start:0,end:extent})
      : extent===size&&size>=56&&(sameBytes(target,temp,size,{start:size-48,end:size})||
        sameBytes(target,temp,size,{start:0,end:size-48}));
  }
  // Only an independently verified policy transfer may repair a registered
  // regular file. A different archive at its name is not proof of corruption.
  function inspectImport(row:Journal,temp:string){
    const key=row.receipt.manifestSha256,target=file(key),before=records.get(key);
    checkRoots();
    if(hasEntry(stagingPath(row.id)))fail(importConflict);
    if(before)checkImportRecord(row,before);
    if(!hasEntry(target))return;
    const st=lstatSync(target);
    if(!before||!st.isFile()||st.nlink!==1)fail(importConflict);
    const old=archivePublicationIdentity(target),size=row.receipt.archiveBytes;
    if(sameBytes(target,temp,size))return {duplicate:old};
    if(!relatedPolicy(target,temp,st.size,size)||old.ino==="0"||hasEntry(quarantinePath(row)))fail(importConflict);
    flushArchive(target,old);
    return {damaged:old};
  }
  function retainDamaged(row:Journal,target:string,before:Entry|undefined){
    const damaged=row.damagedIdentity!;
    if(!before||damaged.ino==="0")throw Error(importConflict);
    checkImportRecord(row,before);
    const backup=quarantinePath(row);
    // A restarted process must not trust damage or ownership just because
    // someone wrote an identity into the journal.
    if(recovering&&!relatedPolicy(hasEntry(backup)?backup:target,publicationInfo(row).archive,
      Number(damaged.size),row.receipt.archiveBytes))fail(importConflict);
    if(!hasEntry(backup)){
      if(row.committedIdentity||lstatSync(target).nlink!==1)fail(importConflict);
      assertIdentity(target,damaged);
      linkSync(target,backup);
      syncDirectory(dirname(backup));
    }
    assertIdentity(backup,damaged);
    if(!hasEntry(target))return false;
    if(samePublicationIdentity(target,requireIdentity(row)))return false;
    if(row.committedIdentity||lstatSync(target).nlink!==2)fail(importConflict);
    assertIdentity(target,damaged);
    return true;
  }
  function finishPublication(row:Journal,verifiedDuplicate?:PublicationIdentity){
    checkRoots();
    assertCurrentJournal(row);
    const identity=requireIdentity(row),key=row.receipt.manifestSha256;
    const temp=join(library,row.id+".rls"),target=file(key);
    const before=records.get(key);
    const staged=stagingPath(row.id);
    const hasTemp=hasEntry(temp);
    if(hasEntry(staged))assertIdentity(staged,identity);
    const source=hasTemp?temp:staged;
    if(hasTemp)flushArchive(temp,identity);
    if(verifiedDuplicate)assertIdentity(target,verifiedDuplicate);
    const replacing=!!row.damagedIdentity&&retainDamaged(row,target,before);
    const needsLink=replacing||!hasEntry(target);
    if(row.committedIdentity){
      assertIdentity(target,row.committedIdentity);
    }else if(!needsLink){
      // Before a crash, link may have succeeded already. A separately known
      // registered duplicate is accepted only after exact bytes match.
      const same=samePublicationIdentity(target,identity);
      if(!same&&!(before&&status(before)&&
          (verifiedDuplicate||(hasEntry(source)&&sameBytes(target,source,row.receipt.archiveBytes)))))
        fail("研究档已存在或冲突，请保留原档");
    }else{
      // The old writer refuses an unregistered digest name, even on a
      // same-study retry. Keep the durable second link outside its library
      // until a catalog row exists. The source stays owned until commit.
      if(!hasEntry(staged)){
        if(!hasTemp)fail("研究档恢复失败，缺少原始档案");
        linkSync(temp,staged);
        syncDirectory(home);
      }
      assertIdentity(staged,identity);
    }
    const archive=needsLink?staged:target;
    const targetIdentity=needsLink?identity:archivePublicationIdentity(archive);
    if(regular(archive)!==row.receipt.archiveBytes)fail("研究档大小不符");
    flushArchive(archive,targetIdentity);
    syncDirectory(dirname(archive));
    options.checkpoint?.("after-archive");
    checkRoots();
    if(replacing)checkImportRecord(row,before!);
    if(needsLink&&!replacing&&hasEntry(target))fail("研究档已存在或冲突，请保留原档");
    const preserveSource=row.receipt.publicationOrigin==="policy-import/1"&&before&&
      before.receipt.gameId===row.receipt.gameId&&before.receipt.nodes===row.receipt.nodes&&
      before.receipt.archiveBytes===row.receipt.archiveBytes&&isDeepStrictEqual(before.receipt.board,row.receipt.board);
    const entry:Entry=before
      ? preserveSource?before:{...before,trash:recovering && before.trash===true,receipt:row.receipt}
      : {title:row.title,created:new Date().toISOString(),receipt:row.receipt};
    records.set(key,entry);
    try{
      persist();
      const onDisk=readCatalog();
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
    if(needsLink){
      checkRoots();
      assertCurrentJournal(row);
      assertIdentity(staged,identity);
      if(replacing){
        checkImportRecord(row,entry);
        assertIdentity(quarantinePath(row),row.damagedIdentity!);
        assertIdentity(target,row.damagedIdentity!);
        unlinkSync(target);
        syncDirectory(library);
        options.checkpoint?.("after-repair-unlink");
      }
      linkSync(staged,target); // never replace a file that appeared during commit
      syncDirectory(library);
    }
    options.checkpoint?.("after-public-link");
    assertIdentity(target,targetIdentity);
    const previous=archivePublicationIdentity(pending);
    assertCurrentJournal(row);
    const committed=journal.parse({...row,format:"asksolver-publication/2",committedIdentity:targetIdentity});
    durableJson(pending,committed,{previous,verify(){
      assertIdentity(target,targetIdentity);
      assertCurrentJournal(row);
    }});
    options.checkpoint?.("after-commit-marker");
    if(hasEntry(staged)){
      assertIdentity(staged,identity);
      unlinkSync(staged);
      syncDirectory(home);
    }
    if(hasEntry(temp)){
      assertIdentity(temp,identity); // only unlink our own file name/object
      unlinkSync(temp);
      syncDirectory(library);
    }
    options.checkpoint?.("after-source-unlink");
    assertIdentity(target,targetIdentity);
    assertCurrentJournal(committed);
    unlinkSync(pending);
    syncDirectory(home);
    return entry.receipt;
  }
  async function recoverAuthenticatedPublication(authenticate:(p:NonNullable<ReturnType<typeof pendingPublication>>)=>Promise<PublicationIdentity>){
    if(recovering)fail("研究档登记恢复正在运行");
    checkRoots();
    const [path]=journals();
    if(!path)return;
    const {raw,row}=readJournal(path);
    const info=publicationInfo(row);
    recovering=true;
    try{
      // authenticate must be a trusted host's actual full byte/semantic
      // decoder plus root identity check, never a caller-supplied HTTP proof.
      const verified=publicationIdentity.parse(await authenticate(info));
      checkRoots();
      if(JSON.stringify(verified)!==JSON.stringify(info.identity)||
         readJournal(path).raw!==raw)fail("研究档登记恢复证据已变化");
      assertIdentity(info.archive,verified);
      isolateJournal(path,raw);
      // A previous version wrote the import journal before noticing a damaged
      // registered copy. Only this pre-staging case may acquire a repair proof.
      // Once staging started, a conflicting public link is a concurrent change.
      if(path===pending&&row.format==="asksolver-publication/2"&&!row.committedIdentity&&
         !row.damagedIdentity&&row.receipt.publicationOrigin==="policy-import/1"&&
         records.has(info.manifestSha256)&&info.archive===join(library,row.id+".rls")&&
         !hasEntry(stagingPath(row.id))){
        const prior=inspectImport(row,info.archive);
        if(prior?.damaged){
          const previous=archivePublicationIdentity(pending);
          const repaired={...row,damagedIdentity:prior.damaged};
          const verify=()=>{
            assertCurrentJournal(row);
            assertIdentity(info.archive,verified);
            assertIdentity(file(info.manifestSha256),repaired.damagedIdentity);
          };
          verify();
          durableJson(pending,repaired,{previous,verify});
          return finishPublication(repaired);
        }
        return finishPublication(row,prior?.duplicate);
      }
      return finishPublication(row);
    }finally{recovering=false;}
  }

  // Reads remain available; no new expensive writer can start behind an
  // unresolved journal. The host must authenticate it before resuming.
  function ensureWritable(){
    checkRoots();
    if(journals().length||recovering)fail("研究档登记恢复失败，请保留原档与恢复记录");
  }
  function ownsPublication(id:string){
    return journals().some(path=>{
      try{return readJournal(path).row.id===id;}
      catch{return true;} // uncertain ownership: preserve, never discard
    });
  }
  type AuthenticateExport = (p: {
    archive: string;
    manifestSha256: string;
    receipt: Entry["receipt"];
    identity: PublicationIdentity;
  }) => Promise<PublicationIdentity>;

  // An export owns a full, independent copy. The two names used in each
  // atomic publication share data. Allow for allocation rounding and metadata.
  function prepareExport(key: string) {
    const id = studyDigest.parse(key), row = records.get(id);
    if (!row || row.trash || !status(row)) throw Error("研究档不可用，无法导出");
    ensureWritable();
    const archive = file(id), source = archivePublicationIdentity(archive);
    const root = lstatSync(exportsDir, { bigint: true });
    if (!root.isDirectory()) fail("导出目录无效");
    const registered = row.receipt, receipt = { ...registered, title: row.title };
    const size = Number(source.size);
    const bytes = size + Buffer.byteLength(JSON.stringify(receipt)) + 3 * 65536;
    if (!Number.isSafeInteger(bytes) || size !== row.receipt.archiveBytes)
      throw Error("导出研究身份已变化");

    async function run(authenticate: AuthenticateExport, signal?: AbortSignal) {
      signal?.throwIfAborted();
      const checkSource = () => {
        ensureWritable();
        if (records.get(id) !== row) fail("导出研究身份已变化");
        assertIdentity(archive, source);
      };
      // Check again after any wait for a desktop grant. An export is outside
      // the library quota but pays the same free-space margin on its volume.
      checkSource();
      checkExportDirectory(exportsDir, root);
      assertFits(bytes, volumeSpace(exportsDir).availableBytes);
      const dir = join(exportsDir, randomUUID());
      mkdirSync(dir);
      const created = lstatSync(dir, { bigint: true });
      const checkDestination = () => {
        checkRoots();
        checkExportDirectory(exportsDir, root);
        checkExportDirectory(dir, created);
      };
      const partial = join(dir, "study.rls.partial"), target = join(dir, "study.rls");
      const marker = join(dir, "receipt.json");
      let owned: PublicationIdentity | undefined;
      let pending = partial;
      try {
        checkDestination();
        const input = openSync(archive, "r");
        try {
          if (!isDeepStrictEqual(handleIdentity(input), source)) fail("导出研究身份已变化");
          const output = openSync(partial, "wx");
          let offset = 0;
          try {
            const buffer = Buffer.allocUnsafe(Math.min(M, size));
            while (offset < size) {
              const count = Math.min(buffer.length, size - offset);
              if (readSync(input, buffer, 0, count, offset) !== count) fail("导出研究档不完整");
              for (let written = 0; written < count;) {
                const n = writeSync(output, buffer, written, count - written, offset);
                if (n <= 0) fail("导出写入失败");
                offset += n;
                written += n;
              }
              if (signal && offset < size) {
                // Let host cancellation reach the copy, even for very large
                // files. Never resume writing a replaced or aliased partial.
                const current = handleIdentity(output);
                if (Number(current.size) !== offset) fail("导出研究身份已变化");
                owned = current;
                await yieldToHost();
                signal.throwIfAborted();
                if (!singleExportCopy(partial, owned)) fail("导出研究身份已变化");
                owned = undefined;
              }
            }
            fsyncSync(output);
            const current = handleIdentity(output);
            if (Number(current.size) !== size) fail("导出研究身份已变化");
            owned = current;
          } catch (error) {
            try {
              const current = handleIdentity(output);
              if (!owned && Number(current.size) === offset) owned = current;
            } catch { /* Without a handle identity, preserve the partial. */ }
            throw error;
          } finally { closeSync(output); }
          if (Number(owned.size) !== size || !isDeepStrictEqual(handleIdentity(input), source))
            fail("导出研究身份已变化");
        } finally { closeSync(input); }
        checkSource();
        checkDestination();
        if (!singleExportCopy(partial, owned)) fail("导出研究身份已变化");
        const verified = await authenticate({
          archive: partial, manifestSha256: id, receipt: registered, identity: { ...owned },
        });
        signal?.throwIfAborted();
        if (!isDeepStrictEqual(verified, owned)) fail("导出研究身份已变化");
        checkSource();
        checkDestination();
        if (hasEntry(marker) || !singleExportCopy(partial, owned)) fail("导出研究身份已变化");
        linkSync(partial, target);
        assertIdentity(target, owned);
        syncDirectory(dir);
        assertIdentity(partial, owned);
        unlinkSync(partial);
        pending = target;
        checkSource();
        if (!singleExportCopy(target, owned)) fail("导出研究身份已变化");
        durableJson(marker, receipt, "exclusive");
        syncDirectory(exportsDir);
        return { path: dir };
      } catch (error) {
        // Roll back only our uncommitted copy. Keep changed names, other
        // links, a vanishing source and every directory with a receipt.
        try {
          checkDestination();
          assertIdentity(archive, source);
          if (owned && !hasEntry(marker) && singleExportCopy(pending, owned)) {
            unlinkSync(pending);
            rmdirSync(dir); // only if empty
          }
        } catch { /* Preserve the original failure and any uncertain files. */ }
        throw error;
      }
    }
    return { bytes, receipt: registered, run };
  }
  async function exportAuthenticated(key: string, authenticate: AuthenticateExport) {
    return prepareExport(key).run(authenticate);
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
    registeredReceipt,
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
      const prior=receipt.publicationOrigin==="policy-import/1"?inspectImport(row,temp):undefined;
      if(prior?.damaged)row.damagedIdentity=prior.damaged;
      if(prior?.duplicate)assertIdentity(file(receipt.manifestSha256),prior.duplicate);
      assertIdentity(temp,identity);
      durableJson(pending,row,"exclusive");
      options.checkpoint?.("after-journal");
      return finishPublication(row,prior?.duplicate);
    },
    manage,
    prepareExport,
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
    // Resolve only the requested shortcuts. A full list would also stat and
    // read bookmarks for unrelated studies on every opening of the panel.
    recentTitles(digests:readonly string[]) {
      const titles=new Map<string,string>();
      if (!digests.length) return titles;
      const pending=pendingKeys();
      for(const id of digests){
        const row=records.get(id);
        if(row && !row.trash && !pending.has(id) && status(row)) titles.set(id,row.title);
      }
      return titles;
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
