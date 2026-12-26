using System;
using System.IO;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

// A delta is transport only. The bootloader sees the original v1 ticket and
// byte-identical ZIP, never a patch, a partially updated folder or a module path.
internal sealed class UpdateDelta {
    internal string BaseHash;
    internal UpdateTicket Patch;

    internal static UpdateDelta Parse(string wire, UpdateTicket target) {
        if(String.IsNullOrEmpty(wire) || wire.Length>8192) throw new InvalidDataException();
        string[] s=wire.Split('\n');
        if(s.Length!=8 || s[0]!=UpdateTicket.Protocol+"/delta/1" ||
           s[1]!=target.Serial.ToString(CultureInfo.InvariantCulture) ||
           s[2]!=target.Tag || s[3]!=target.Hash ||
           !Regex.IsMatch(s[4],@"\A[a-f0-9]{64}\z") ||
           !Regex.IsMatch(s[5],@"\A[1-9][0-9]{0,8}\z") ||
           !Regex.IsMatch(s[6],@"\A[a-f0-9]{64}\z")) throw new InvalidDataException();
        UpdateTicket.VerifySignature(wire,s[7]);
        var patch=new UpdateTicket { Hash=s[6], Bytes=Int64.Parse(s[5],CultureInfo.InvariantCulture) };
        if(target.Bytes>UpdateTicket.MaxBytes || patch.Bytes+wire.Length>=target.Bytes) throw new InvalidDataException();
        return new UpdateDelta { BaseHash=s[4], Patch=patch };
    }

    internal string Source(UpdateStore state) {
        if(state.Active!=null) {
            var active=UpdateTicket.Parse(state.Active);
            if(active.Hash==BaseHash && active.Serial==ReleasePin.Serial) return UpdateStore.Package(active);
        } else if(Environment.GetEnvironmentVariable("RIVERLINE_EMBEDDED_SHA256")==BaseHash)
            return UpdateStore.Embedded;
        return null;
    }

    // Keep one handle open from authentication through the last copy.
    internal void Rebuild(UpdateTicket target, Stream source, Stream patch, Stream output) {
        Patch.Authenticate(patch);
        if(source.Length>UpdateTicket.MaxBytes || output.Length!=0 || output.Position!=0) throw new InvalidDataException();
        new UpdateTicket { Bytes=source.Length, Hash=BaseHash }.Authenticate(source);
        var reader=new BinaryReader(patch);
        if(Encoding.ASCII.GetString(reader.ReadBytes(8))!="RLDP0001") throw new InvalidDataException();
        byte[] buffer=new byte[65536];
        int records=0;
        while(patch.Position<patch.Length) {
            int offset=reader.ReadInt32(), length=reader.ReadInt32();
            if(++records>8193 || length<=0 || length>target.Bytes-output.Position ||
               offset < -1 || (offset>=0 && (long)offset+length>source.Length))
                throw new InvalidDataException();
            var input=offset==-1 ? patch : source;
            if(offset>=0) source.Position=offset;
            while(length>0) {
                int got=input.Read(buffer,0,Math.Min(length,buffer.Length));
                if(got<=0) throw new EndOfStreamException();
                output.Write(buffer,0,got);
                length-=got;
            }
        }
        target.Authenticate(output);
    }
}

internal static class UpdateStage {
    internal static void Apply(UpdateTicket target, UpdateDelta delta, Action<string,Stream,long> fetch) {
        string dest=UpdateStore.Package(target);
        string temp=Path.Combine(UpdateStore.Root,Guid.NewGuid().ToString("N")+".part");
        string patch=Path.Combine(UpdateStore.Root,Guid.NewGuid().ToString("N")+".part");
        var state=UpdateStore.Load();
        Check(state,target);
        long needed=target.Bytes+(delta==null ? 0 : delta.Patch.Bytes)+850L*1024*1024;
        if(new DriveInfo(Path.GetPathRoot(temp)).AvailableFreeSpace<needed) throw new IOException();
        try {
            using(var zip=new FileStream(temp,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None)) {
                if(delta==null) {
                    fetch("AskSolver-policy-win-x64.zip",zip,target.Bytes);
                    target.Authenticate(zip);
                } else {
                    var path=delta.Source(state);
                    if(path==null) throw new InvalidDataException();
                    UpdateStore.Local(path);
                    using(var source=File.OpenRead(path))
                    using(var diff=new FileStream(patch,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None)) {
                        fetch("AskSolver-policy-win-x64.delta",diff,delta.Patch.Bytes);
                        delta.Rebuild(target,source,diff,zip);
                    }
                }
                zip.Flush(true);
            }
            state=UpdateStore.Load();
            Check(state,target);
            if(File.Exists(dest)) {UpdateStore.Local(dest);File.Replace(temp,dest,null);}
            else File.Move(temp,dest);
            state.Pending=target.Wire;
            state.Highest=target.Serial;
            state.Save();
        } finally {
            if(File.Exists(temp)) File.Delete(temp);
            if(File.Exists(patch)) File.Delete(patch);
        }
    }
    private static void Check(UpdateStore state, UpdateTicket target) {
        if(state.Rollback || state.Pending!=null || target.Serial<=Math.Max(state.Highest,ReleasePin.Serial))
            throw new InvalidOperationException();
    }
}
