// Reuse compressed file bodies, never re-compress on the client. Headers,
// timestamps, data descriptors and the directory always come from the target.
import { createHash } from "node:crypto";

const hash = data => createHash("sha256").update(data).digest("hex");
function moduleName(path) {
  const [dir] = path.split("/");
  if (dir === "dist") return "ui";
  if (dir === "gpu" || dir === "study-runtime" || dir === "native") return dir;
  if (dir === "compact") return path.startsWith("compact/python/") ? "python" : "cpu";
  if (dir === "node.exe") return "node";
  if (dir === "server.mjs" || dir === "compact-entry.py") return "service";
  return "desktop";
}

// Only the bounded ZIP32 format produced by pack-compact-trial.ps1.
// We don't extract, evaluate paths, or depend on ZIP CRC for equality.
function entries(buf) {
  const end = buf.length - 22;
  if (end < 0 || buf.readUInt32LE(end) !== 0x06054b50 ||
      buf.readUInt32LE(end+4) !== 0 || buf.readUInt16LE(end+20) !== 0)
    throw Error("Expected single-volume ZIP32");
  const count = buf.readUInt16LE(end+10);
  let pos = buf.readUInt32LE(end+16);
  if (!count || count > 4096 || count !== buf.readUInt16LE(end+8) ||
      pos + buf.readUInt32LE(end+12) !== end) throw Error("Invalid update directory");
  const result = [], limit = pos;
  for (let i=0; i<count; i++) {
    if (pos+46>end || buf.readUInt32LE(pos)!==0x02014b50) throw Error("Missing central record");
    const offset = buf.readUInt32LE(pos+42), size = buf.readUInt32LE(pos+20);
    const nameLen = buf.readUInt16LE(pos+28);
    const name = buf.subarray(pos+46,pos+46+nameLen);
    if (offset+30>limit || buf.readUInt32LE(offset)!==0x04034b50 ||
        buf.readUInt16LE(offset+26)!==nameLen ||
        !buf.subarray(offset+30,offset+30+nameLen).equals(name))
      throw Error("Bad local record");
    const start = offset+30+nameLen+buf.readUInt16LE(offset+28);
    if(start+size>limit) throw Error("Invalid entry length");
    result.push({offset,start,size,path:name.toString("utf8")});
    pos += 46+nameLen+buf.readUInt16LE(pos+30)+buf.readUInt16LE(pos+32);
  }
  if(pos!==end) throw Error("Invalid central directory size");
  result.sort((a,b)=>a.offset-b.offset);
  let cursor=0;
  for(const e of result) {
    if(e.offset<cursor) throw Error("Overlapping entries");
    cursor=e.start+e.size;
  }
  return result;
}

// RLDP0001, then signed Int32LE source offset (-1 = literal), UInt32LE
// count and optional literal bytes. Records reconstruct the ZIP in order.
export function buildDelta(base,target) {
  const index=new Map();
  for(const e of entries(base)) {
    if(e.size>16) index.set(hash(base.subarray(e.start,e.start+e.size)),e);
  }
  const parts=[Buffer.from("RLDP0001")], modules={};
  function emit(offset, length, data) {
    if(!length) return;
    const header=Buffer.alloc(8);
    header.writeInt32LE(offset);
    header.writeUInt32LE(length,4);
    parts.push(header);
    if(data) parts.push(data);
  }
  let cursor=0;
  for(const e of entries(target)) {
    const stats=modules[moduleName(e.path)] ??= {reused:0, sent:0};
    const bytes=target.subarray(e.start,e.start+e.size);
    const old=e.size>16 && index.get(hash(bytes));
    if(!old || !bytes.equals(base.subarray(old.start,old.start+old.size))) {
      stats.sent+=e.size;
      continue;
    }
    stats.reused+=e.size;
    emit(-1,e.start-cursor,target.subarray(cursor,e.start));
    emit(old.start,e.size);
    cursor=e.start+e.size;
  }
  emit(-1,target.length-cursor,target.subarray(cursor));
  return {delta:Buffer.concat(parts),modules};
}
