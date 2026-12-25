using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Windows.Forms;

internal static partial class IndependentCpuBootstrap {
    private static readonly string ResourceName = "Riverline.CpuPayload.zip";
    private static StartupFeedback feedback;
    private static void ShowFeedback(StartupPhase phase) {
        if(feedback!=null) feedback.Show(phase);
    }
    private static void StopFeedback() {if(feedback!=null) feedback.Stop();}
    [STAThread] private static void Main() {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        feedback=new StartupFeedback();
        try {
            string host=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
#if RIVERLINE_COMPACT_TRIAL
                "Riverline","CpuS3Trial","versions");
#elif RIVERLINE_PRODUCT
                "Riverline","OriginalWorkbench","versions");
#else
                "Riverline","CPUWorkbench","versions");
#endif
            Directory.CreateDirectory(host);
            CheckNotRedirected(host);
#if RIVERLINE_UPDATES
            bool first;
            using(var mutex=new System.Threading.Mutex(true,@"Local\Riverline.CpuS3Trial.Update",out first)) {
                if(!first) {MessageBox.Show("AskSolver 已经在运行。");return;}
                ShowFeedback(StartupPhase.Checking);
                LaunchCurrent(host);
            }
#else
            ShowFeedback(StartupPhase.Checking);
            string folder=Path.Combine(host,DesktopPayloadPin.Sha256.Substring(0,24));
            using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream(ResourceName)) {
                if(stream==null || Hash(stream)!=DesktopPayloadPin.Sha256) throw new IOException("Installer payload verification failed.");
                stream.Seek(0,SeekOrigin.Begin);
                using(var archive=new ZipArchive(stream,ZipArchiveMode.Read)) {
                    if(!Directory.Exists(folder)) {
                        ShowFeedback(StartupPhase.Installing);
                        var stage=Path.Combine(host,"stage-"+Guid.NewGuid().ToString("N"));
                        Directory.CreateDirectory(stage);
                        VerifyArchive(archive,stage,true);
                        try { Directory.Move(stage,folder); }
                        catch(IOException) { if(!Directory.Exists(folder)) throw; }
                    }
                    VerifyArchive(archive,folder,false);
                }
            }
            string exe=Path.Combine(folder,"AskSolver-Workbench.exe");
            if(!File.Exists(exe)) exe=Path.Combine(folder,"Riverline-CPU-Workbench.exe");
            if(!File.Exists(exe)) throw new IOException("Verified CPU workbench not found.");
            StopFeedback();
            using(var app=Process.Start(new ProcessStartInfo(exe){UseShellExecute=false,WorkingDirectory=folder})) {
                if(app==null) throw new IOException("Could not start the CPU workbench.");
                app.WaitForExit();
                Environment.ExitCode=app.ExitCode;
            }
#endif
        } catch(Exception) {
            StopFeedback();
            MessageBox.Show("The local CPU workbench could not be verified or started. No study data was changed.",
                "AskSolver Workbench",MessageBoxButtons.OK,MessageBoxIcon.Error);
            Environment.ExitCode=1;
        } finally { StopFeedback(); }
    }
    private static string Hash(Stream stream) {
        using(var sha=SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","").ToLowerInvariant();
    }
    private static void CheckNotRedirected(string p) {
        for(string dir=p; !String.IsNullOrEmpty(dir); dir=Path.GetDirectoryName(dir)){
            if((File.GetAttributes(dir)&FileAttributes.ReparsePoint)!=0) throw new IOException("Redirected product path.");
        }
    }
    private static void VerifyArchive(ZipArchive archive,string folder,bool extract) {
        CheckNotRedirected(folder);
        var pathRoot=Path.GetFullPath(folder).TrimEnd(Path.DirectorySeparatorChar)+Path.DirectorySeparatorChar;
        var names=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if(archive.Entries.Count<5 || archive.Entries.Count>4096) throw new IOException("Invalid payload inventory.");
        long expanded=0;
        foreach(var entry in archive.Entries) {
            string path=Path.GetFullPath(Path.Combine(pathRoot,entry.FullName));
            if(!path.StartsWith(pathRoot,StringComparison.OrdinalIgnoreCase) || entry.Name.Length==0 ||
                entry.FullName.IndexOf(':')>=0 || !names.Add(path)) throw new IOException("Invalid payload path.");
            expanded=checked(expanded+entry.Length);
            if(expanded>650L*1024*1024) throw new IOException("Unexpected payload size.");
            if(extract) {
                var dir=Path.GetDirectoryName(path);
                Directory.CreateDirectory(dir); CheckNotRedirected(dir);
                using(var output=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None))
                using(var input=entry.Open()) input.CopyTo(output);
            } else {
                if(!File.Exists(path) || new FileInfo(path).Length!=entry.Length) throw new IOException("Installed file is missing.");
                CheckNotRedirected(path);
                using(var input=entry.Open())
                using(var saved=File.OpenRead(path))
                    if(Hash(input)!=Hash(saved)) throw new IOException("Installed payload changed.");
            }
        }
        if(!extract)
            foreach(string file in Directory.EnumerateFiles(folder,"*",SearchOption.AllDirectories)) {
                CheckNotRedirected(file);
                if(!names.Contains(Path.GetFullPath(file))) throw new IOException("Unknown file in installed payload.");
            }
    }
}
