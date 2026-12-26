// Compiled only by test-update-delta.ps1, with disposable keys and state.
// Exercise the real staging, extraction and promotion code. Never open the
// normal workbench or a user's study library, even on an expected failure.
#if RIVERLINE_UPDATE_TEST
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Threading;

internal static partial class IndependentCpuBootstrap {
    static string Host, Release;
    static UpdateTicket Target;
    static UpdateDelta Delta;
    static int Rate;
    static long Transfer;
    static void Require(bool ok) {
        if(!ok) throw new InvalidOperationException("Unexpected update result");
    }
    static void Reject(Action action) {
        try { action(); }
        catch(InvalidDataException) {return;}
        catch(InvalidOperationException) {return;}
        catch(FormatException) {return;}
        throw new Exception("Invalid input accepted");
    }
    static void Fetch(string name, Stream output, long bytes) {
        var clock=Stopwatch.StartNew();
        using(var file=File.OpenRead(Path.Combine(Release,name))) {
            Require(file.Length==bytes);
            int n;
            var buffer=new byte[65536];
            while((n=file.Read(buffer,0,buffer.Length))>0) {
                output.Write(buffer,0,n);
                if(Rate>0) {
                    long wait=output.Position*8000/Rate-clock.ElapsedMilliseconds;
                    if(wait>0) Thread.Sleep((int)wait);
                }
            }
        }
        Transfer=clock.ElapsedMilliseconds;
    }
    static void NoChange() {
        var s=UpdateStore.Load();
        Require(s.Active==null && s.Pending==null && s.Highest==0 &&
            !File.Exists(UpdateStore.Package(Target)) &&
            Directory.GetFiles(UpdateStore.Root,"*.part").Length==0);
    }
    static void Corrupt(string name, Stream s, long count) {
        Fetch(name,s,count);
        s.Position=0;
        int b=s.ReadByte();
        s.Position=0;
        s.WriteByte((byte)(b^1));
    }
    static void Negative(string ticket) {
        // A tiny offline fixture must never replace the cached standard base.
        using(var stream=new MemoryStream()) {
            using(var zip=new ZipArchive(stream,ZipArchiveMode.Create,true))
                zip.CreateEntry("webview2-runtime-x64.exe");
            stream.Position=0;
            var digest=Hash(stream);
            stream.Position=0;
            using(var zip=new ZipArchive(stream,ZipArchiveMode.Read)) CacheEmbedded(stream,zip,digest);
            using(var cached=File.OpenRead(UpdateStore.Embedded)) Require(Hash(cached)==DesktopPayloadPin.Sha256);
        }
        Reject(()=>UpdateDelta.Parse(ticket.Replace(Target.Tag,"v0.0.0"),Target));
        Reject(()=>UpdateDelta.Parse(ticket.Substring(0,ticket.LastIndexOf('\n')+1)+"AAAA",Target));
        Reject(()=>UpdateTicket.Parse(Target.Wire.Replace(Target.Tag,"v0.0.0")));
        Reject(()=>UpdateStage.Apply(Target,Delta,Corrupt));
        Reject(()=>UpdateStage.Apply(Target,Delta,(n,s,b)=>s.WriteByte(0)));
        Reject(()=>UpdateStage.Apply(Target,null,Corrupt));
        NoChange();
        var before=Environment.GetEnvironmentVariable("RIVERLINE_EMBEDDED_SHA256");
        Environment.SetEnvironmentVariable("RIVERLINE_EMBEDDED_SHA256",null);
        Require(Delta.Source(UpdateStore.Load())==null);
        Environment.SetEnvironmentVariable("RIVERLINE_EMBEDDED_SHA256",before);
        using(var f=File.OpenWrite(UpdateStore.Embedded)) f.WriteByte(1);
        Reject(()=>UpdateStage.Apply(Target,Delta,Fetch));
        NoChange();
        Prepare(Host,null); // restore only from the authenticated built-in ZIP
        string old=Prepare(Host,null);
        UpdateStage.Apply(Target,Delta,Fetch);
        int probes=0, launches=0;
        LaunchCurrent(Host,(exe,probe)=>{
            if(probe) {probes++; return 11;}
            Require(exe==old); launches++; return 0;
        });
        var state=UpdateStore.Load();
        Require(probes==1 && launches==1 && state.Active==null && state.Pending==null &&
                state.Highest==Target.Serial && state.Recovered);
        Reject(()=>UpdateStage.Apply(Target,null,Fetch));
        Console.WriteLine("PASS signature / truncated / corrupted base and downloads / failed probe / replay");
    }
    internal static void Run(string[] args) {
        string home=Path.GetFullPath(Environment.GetEnvironmentVariable("RIVERLINE_UPDATE_TEST_HOME"));
        Require(UpdateStore.Root==Path.Combine(home,"updates-v1") && !Directory.Exists(home));
        Host=Path.Combine(home,"versions");
        Directory.CreateDirectory(Host);
        UpdateStore.Load();
        Release=args[0];
        Target=UpdateTicket.Parse(File.ReadAllText(Path.Combine(Release,"AskSolver-policy-win-x64.ticket")));
        bool full=args[1]=="full";
        bool live=args[3]=="probe";
        string ticket=full ? null : File.ReadAllText(Path.Combine(Release,"AskSolver-policy-win-x64.delta.ticket"));
        Delta=full ? null : UpdateDelta.Parse(ticket,Target);
        Environment.SetEnvironmentVariable("RIVERLINE_EMBEDDED_SHA256",DesktopPayloadPin.Sha256);
        string old=Prepare(Host,null);
        if(args[1]=="negative") {Negative(ticket);return;}
        if(args[1]=="webview-active") {
            UpdateStage.Apply(Target,Delta,Fetch);
            int probeCount=0,activeCount=0,embeddedCount=0,reports=0;
            int dependencyCode=WebViewStartupReport.ExitCode("runtime-registered-unavailable");
            LaunchCurrent(Host,(exe,probe)=>{
                if(probe) {probeCount++;return 0;}
                if(exe!=old) {activeCount++;return dependencyCode;}
                embeddedCount++;return 0;
            },(code,path)=>{reports++;});
            var recovered=UpdateStore.Load();
            Require(probeCount==1 && activeCount==1 && embeddedCount==1 && reports==0 &&
                recovered.Active==null && recovered.Pending==null && recovered.Highest==Target.Serial && recovered.Recovered && Environment.ExitCode==0);
            string reportedPath=null;
            LaunchCurrent(Host,(exe,probe)=>{
                Require(!probe && exe==old);embeddedCount++;return dependencyCode;
            },(code,path)=>{Require(code==dependencyCode && embeddedCount==2);reportedPath=path;reports++;});
            Require(reports==1 && reportedPath==Path.Combine(home,"last-start.txt") && Environment.ExitCode==dependencyCode);
            Environment.ExitCode=0; // test runner success, not simulated child success
            Console.WriteLine("PASS WebView dependency: active nonzero rolls back without dialog; terminal embedded failure reports once after exit.");
            return;
        }
        if(args[1]=="active") {
            // A v1 launcher may have an active signed ZIP but no embedded cache.
            var active=UpdateTicket.Parse(File.ReadAllText(Path.Combine(
                Path.GetDirectoryName(Release),"release1","AskSolver-policy-win-x64.ticket")));
            File.Move(UpdateStore.Embedded,UpdateStore.Package(active));
            new UpdateStore {Active=active.Wire, Highest=active.Serial}.Save();
            Environment.SetEnvironmentVariable("RIVERLINE_EMBEDDED_SHA256",null);
            UpdateStage.Apply(Target,Delta,Fetch);
            var upgraded=UpdateStore.Load();
            Require(upgraded.Pending==Target.Wire && upgraded.Active==active.Wire);
            using(var zip=File.OpenRead(UpdateStore.Package(Target))) Target.Authenticate(zip);
            Console.WriteLine("PASS active v1 base without embedded cache");
            return;
        }
        Rate=Int32.Parse(args[2]);
        long probeMs=0;
        int probes=0, launches=0;
        string installed=null;
        var clock=Stopwatch.StartNew();
        UpdateStage.Apply(Target,Delta,Fetch);
        long staged=clock.ElapsedMilliseconds;
        LaunchCurrent(Host,(exe,probe)=>{
            if(!probe) {launches++;installed=exe;return 0;}
            probes++;
            long t=clock.ElapsedMilliseconds;
            int result=live ? StartVersion(exe,true) : 0;
            probeMs=clock.ElapsedMilliseconds-t;
            return result;
        });
        clock.Stop();
        var state=UpdateStore.Load();
        Require(state.Active==Target.Wire && !state.Recovered && state.Pending==null &&
            installed!=old && probes==1 && launches==1);
        using(var zip=File.OpenRead(UpdateStore.Package(Target))) Target.Authenticate(zip);
        Require(Prepare(Host,state.Active)==installed);
        Console.WriteLine("{0} bytes={1} transferMs={2} stageMs={3} probeMs={4} totalMs={5} sha={6}",
            args[1], full ? Target.Bytes : Delta.Patch.Bytes,Transfer,staged,probeMs,clock.ElapsedMilliseconds,Target.Hash);
        state.Rollback=true;
        state.Save();
        LaunchCurrent(Host,(exe,probe)=>{Require(!probe && exe==old);launches++;return 0;});
        Require(launches==2 && UpdateStore.Load().Active==null && UpdateStore.Load().Recovered);
        Console.WriteLine("PASS activation / exact ZIP / offline verify / manual rollback");
    }
}
internal static class DeltaTest {
    static int Main(string[] args) {
        try {IndependentCpuBootstrap.Run(args);return 0;}
        catch(Exception e) {Console.Error.WriteLine(e);return 1;}
    }
}
#endif
