using System;
using System.IO;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using System.Security.Cryptography;
using System.Web.Script.Serialization;

// Only same-epoch, backwards-readable releases may use this channel.
// Signed tickets travel with payloads, including on offline launches.
internal sealed class UpdateTicket {
    internal string Wire, Tag, Hash;
    internal int Serial;
    internal long Bytes;
    internal const long MaxBytes=650L*1024*1024;
    internal const string Protocol="riverline/tyRant-yun/riverline/win-x64/cpu-s3/1";
    internal static UpdateTicket Parse(string wire) {
        if(String.IsNullOrEmpty(wire) || wire.Length>8192) throw new InvalidDataException();
        string[] s=wire.Split('\n');
        if(s.Length!=6 || s[0]!=Protocol ||
           !Regex.IsMatch(s[1],@"\A[1-9][0-9]{0,8}\z") ||
           !Regex.IsMatch(s[2],@"\Av[0-9]+\.[0-9]+\.[0-9]+(?:-(?:preview|rc)\.[0-9]+)?\z") ||
           s[2].Length>60 || !Regex.IsMatch(s[3],@"\A[1-9][0-9]{0,8}\z") ||
           !Regex.IsMatch(s[4],@"\A[a-f0-9]{64}\z")) throw new InvalidDataException();
        VerifySignature(wire,s[5]);
        var result=new UpdateTicket { Wire=wire,Serial=Int32.Parse(s[1],CultureInfo.InvariantCulture),
            Tag=s[2],Bytes=Int64.Parse(s[3],CultureInfo.InvariantCulture),Hash=s[4] };
        if(result.Bytes>MaxBytes) throw new InvalidDataException();
        return result;
    }
    internal static void VerifySignature(string wire,string signature) {
        byte[] data=Encoding.UTF8.GetBytes(wire.Substring(0,wire.LastIndexOf('\n')));
        using(var rsa=new RSACryptoServiceProvider(new CspParameters(24))) {
            rsa.PersistKeyInCsp=false;
            rsa.FromXmlString(ReleasePin.Key);
            if(!rsa.VerifyData(data,"SHA256",Convert.FromBase64String(signature))) throw new InvalidDataException();
        }
    }
    internal void Authenticate(Stream zip) {
        // A just-downloaded stream is positioned at EOF. Hash the entire payload.
        zip.Position=0;
        using(var sha=SHA256.Create()) {
            if(zip.Length!=Bytes || BitConverter.ToString(sha.ComputeHash(zip)).Replace("-","").ToLowerInvariant()!=Hash)
                throw new InvalidDataException();
            zip.Position=0;
        }
    }
}

internal sealed class UpdateStore {
    public string Active {get;set;}
    public string Previous {get;set;}
    public string Pending {get;set;}
    public int Highest {get;set;}
    public bool Rollback {get;set;}
    public bool Offline {get;set;}
    public bool Recovered {get;set;}
#if RIVERLINE_UPDATE_TEST
    // Compiled only in disposable test builds. No runtime override in releases.
    internal static readonly string Root=Path.Combine(Path.GetFullPath(
        Environment.GetEnvironmentVariable("RIVERLINE_UPDATE_TEST_HOME")),"updates-v1");
#else
    internal static readonly string Root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "Riverline","CpuS3Trial","updates-v1");
#endif
    private static readonly string State=Path.Combine(Root,"state.json");
    internal static void Local(string path) {
        for(string p=path;!String.IsNullOrEmpty(p);p=Path.GetDirectoryName(p))
            if((File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0) throw new IOException("Redirected update path.");
    }
    internal static readonly string Embedded=Path.Combine(Root,"embedded.zip");
    internal static string Package(UpdateTicket t) {return Path.Combine(Root,t.Hash+".zip");}
    internal static UpdateStore Load() {
        Directory.CreateDirectory(Root);
        Local(Root);
        if(!File.Exists(State)) return new UpdateStore();
        Local(State);
        if(new FileInfo(State).Length>65536) throw new InvalidDataException();
        var value=new JavaScriptSerializer().Deserialize<UpdateStore>(File.ReadAllText(State));
        if(value==null) throw new InvalidDataException();
        return value;
    }
    internal void Save() {
        Local(Root);
        string temp=Path.Combine(Root,Guid.NewGuid().ToString("N")+".pending");
        try {
            byte[] bytes=Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(this));
            using(var f=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                f.Write(bytes,0,bytes.Length);
                f.Flush(true);
            }
            if(File.Exists(State)) { Local(State); File.Replace(temp,State,null); }
            else File.Move(temp,State);
        } finally { if(File.Exists(temp)) File.Delete(temp); }
    }
    internal void Revert() {
        Active=Previous;
        Previous=null;
        Rollback=false;
        Pending=null;
        Recovered=true;
        Save();
    }
}
