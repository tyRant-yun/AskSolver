using System;
using System.IO;
using System.Diagnostics;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;

internal static partial class IndependentCpuBootstrap {
    private static string Prepare(string host,string ticket) {
        ShowFeedback(StartupPhase.Checking);
        var t=ticket==null?null:UpdateTicket.Parse(ticket);
        if(t!=null && t.Serial<=ReleasePin.Serial) throw new InvalidDataException();
        var digest=t==null?DesktopPayloadPin.Sha256:t.Hash;
        string folder=Path.Combine(host,digest.Substring(0,24));
        if(t!=null) UpdateStore.Local(UpdateStore.Package(t));
        using(Stream stream=t==null ? Assembly.GetExecutingAssembly().GetManifestResourceStream(ResourceName)
                                    : File.OpenRead(UpdateStore.Package(t))) {
            if(t!=null) t.Authenticate(stream);
            else {
                if(stream==null || Hash(stream)!=digest) throw new IOException();
                stream.Position=0;
            }
            using(var archive=new ZipArchive(stream,ZipArchiveMode.Read)) {
                if(t==null) CacheEmbedded(stream,archive,digest);
                if(!Directory.Exists(folder)) {
                    ShowFeedback(StartupPhase.Installing);
                    string stage=Path.Combine(host,"stage-"+Guid.NewGuid().ToString("N"));
                    Directory.CreateDirectory(stage);
                    try {
                        VerifyArchive(archive,stage,true);
                        VerifyArchive(archive,stage,false);
                        Directory.Move(stage,folder);
                    } finally { if(Directory.Exists(stage)) Discard(stage); }
                } else VerifyArchive(archive,folder,false);
            }
        }
        string exe=Path.Combine(folder,"AskSolver-Workbench.exe");
        if(!File.Exists(exe)) exe=Path.Combine(folder,"Riverline-CPU-Workbench.exe");
        if(!File.Exists(exe)) throw new IOException();
        return exe;
    }
    // Only standard installations need a base before their first in-app
    // upgrade. Never cache an offline installer or depend on this copy to boot.
    private static void CacheEmbedded(Stream stream,ZipArchive archive,string digest) {
        if(stream.Length>UpdateTicket.MaxBytes || archive.GetEntry("webview2-runtime-x64.exe")!=null) return;
        string temp=Path.Combine(UpdateStore.Root,Guid.NewGuid().ToString("N")+".part");
        try {
            UpdateStore.Local(UpdateStore.Root);
            string dest=UpdateStore.Embedded;
            if(File.Exists(dest)) {
                UpdateStore.Local(dest);
                using(var prior=File.OpenRead(dest))
                    if(prior.Length==stream.Length && Hash(prior)==digest) return;
            }
            if(new DriveInfo(Path.GetPathRoot(temp)).AvailableFreeSpace<stream.Length+850L*1024*1024) return;
            using(var output=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                stream.Position=0;
                stream.CopyTo(output);
                output.Flush(true);
            }
            if(File.Exists(dest)) File.Replace(temp,dest,null);
            else File.Move(temp,dest);
        } catch(IOException) {} catch(UnauthorizedAccessException) {}
        finally {stream.Position=0;}
    }
    // Never follow links or remove a shared workspace, even when a probe fails.
    private static void Discard(string dir) {
        try {
            CheckNotRedirected(dir);
            foreach(var child in Directory.GetDirectories(dir)) Discard(child);
            foreach(var file in Directory.GetFiles(dir)) {CheckNotRedirected(file); File.Delete(file);}
            Directory.Delete(dir,false);
        } catch(IOException) {} catch(UnauthorizedAccessException) {}
    }
    private static int StartVersion(string exe,bool probe) {
        if(probe) ShowFeedback(StartupPhase.TestingUpdate); else StopFeedback();
        var start=new ProcessStartInfo(exe){UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(exe)};
        start.EnvironmentVariables["RIVERLINE_EMBEDDED_SHA256"]=DesktopPayloadPin.Sha256;
        string temp=null;
        if(probe) {
            temp=Path.Combine(UpdateStore.Root,"probe-"+Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(temp);CheckNotRedirected(temp);
            start.Arguments="--probe "+Path.GetFileName(temp);
        }
        try {
            using(var app=Process.Start(start)) {
                if(app==null) throw new IOException();
                if(probe && !app.WaitForExit(120000)) {
                    // Only a disposable probe can time out. Never kill a user's workbench.
                    app.Kill();app.WaitForExit();return 1;
                }
                app.WaitForExit();return app.ExitCode;
            }
        } finally {
            // WebView2 may flush its profile after the desktop process exits.
            if(temp!=null) {
                for(int retry=0;retry<12;retry++) {
                    System.Threading.Thread.Sleep(250);
                    if(Directory.Exists(temp)) Discard(temp);
                    if(retry>=3 && !Directory.Exists(temp)) break;
                }
            }
        }
    }
    private static void Retire(string host,string wire,UpdateStore state) {
        if(wire==null || wire==state.Active || wire==state.Previous || wire==state.Pending) return;
        try {
            var t=UpdateTicket.Parse(wire);
            if(t.Hash==DesktopPayloadPin.Sha256) return;
            foreach(var other in new[]{state.Active,state.Previous,state.Pending})
                if(other!=null && UpdateTicket.Parse(other).Hash==t.Hash) return;
            string zip=UpdateStore.Package(t);
            UpdateStore.Local(zip);
            string folder=Path.Combine(host,t.Hash.Substring(0,24));
            if(Directory.Exists(folder)) {
                using(var file=File.OpenRead(zip)) {
                    t.Authenticate(file);
                    using(var archive=new ZipArchive(file,ZipArchiveMode.Read)) VerifyArchive(archive,folder,false);
                }
                Discard(folder);
            }
            File.Delete(zip);
        } catch(Exception) { /* Leave unknown or altered files untouched. */ }
    }
    private static void RemoveInterruptedDownloads() {
        // Called only by the single bootstrap before launching a desktop process.
        // Keep complete archives and anything outside our exact temp naming scheme.
        try {
            UpdateStore.Local(UpdateStore.Root);
            foreach(string f in Directory.GetFiles(UpdateStore.Root)) {
                if(!System.Text.RegularExpressions.Regex.IsMatch(Path.GetFileName(f),@"\A[0-9a-f]{32}\.(part|pending)\z")) continue;
                UpdateStore.Local(f);
                File.Delete(f);
            }
        } catch(IOException) {} catch(UnauthorizedAccessException) {}
    }
    private static void LaunchCurrent(string host) {
        LaunchCurrent(host,StartVersion,(code,lastStart)=>WebViewStartupReport.Show(WebViewStartupReport.Category(code),lastStart));
    }
    // Deterministic update tests may inject the launcher and terminal-report sink.
    private static void LaunchCurrent(string host,Func<string,bool,int> start) {
        LaunchCurrent(host,start,null);
    }
    private static void FinishEmbedded(string host,Func<string,bool,int> start,Action<int,string> report) {
        int code=start(Prepare(host,null),false);
        Environment.ExitCode=code;
        // A category failure is reported only now: all automatic fallback paths are finished.
        if(report!=null && WebViewStartupReport.Category(code)!=null) {
            report(code,Path.Combine(Path.GetDirectoryName(host),"last-start.txt"));
        }
    }
    private static void LaunchCurrent(string host,Func<string,bool,int> start,Action<int,string> report) {
        UpdateStore state;
        try {state=UpdateStore.Load();}
        catch(Exception) {
            MessageBox.Show("无法读取更新记录，将启动内置版本。");
            FinishEmbedded(host,start,report);return;
        }
        RemoveInterruptedDownloads();
        if(state.Rollback) {
            var old=state.Active;
            var cancelled=state.Pending;
            try {state.Revert();Retire(host,old,state);Retire(host,cancelled,state);}
            catch(Exception) {FinishEmbedded(host,start,report);return;}
        }
        if(state.Pending!=null) {
            string candidate=state.Pending;
            // A power loss while trying the candidate must leave the last working version selected.
            state.Pending=null;
            try {
                state.Save();
                var ticket=UpdateTicket.Parse(candidate);
                if(ticket.Serial!=state.Highest || start(Prepare(host,candidate),true)!=0)
                    throw new InvalidDataException();
                var old=state.Previous;
                state.Previous=state.Active;state.Active=candidate;state.Recovered=false;
                state.Save();
                Retire(host,old,state);
            } catch(Exception) {
                try {
                    state=UpdateStore.Load();state.Pending=null;state.Recovered=true;state.Save();
                    Retire(host,candidate,state);
                } catch(Exception) {
                    FinishEmbedded(host,start,report);return;
                }
            }
        }
        // A new standalone installer can supersede old local update slots.
        for(int attempt=0;attempt<2 && state.Active!=null;attempt++) {
            try {
                int code=start(Prepare(host,state.Active),false);
                if(code==0) return;
            } catch(Exception) {}
            var failed=state.Active;
            try {state.Revert();Retire(host,failed,state);}
            catch(Exception) {break;}
        }
        FinishEmbedded(host,start,report);
    }
}
