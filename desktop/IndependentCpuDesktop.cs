using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class IndependentCpuDesktop : Form {
    private readonly WebView2 view = new WebView2();
    private readonly Label status = new Label();
    private readonly StartupCover cover;
    private readonly Stopwatch startupClock=Stopwatch.StartNew();
    private Process runtime;
    private string session;
    private bool stopping;
    private Uri loopback;
    private string diagnostics;
#if RIVERLINE_UPDATES
    private static string probeHome;
    private bool readyForUse;
    private System.Windows.Forms.Timer watchdog;
    private DesktopUpdates updates;

    private void AttachUpdates(CoreWebView2 core) {
        watchdog=new System.Windows.Forms.Timer { Interval=45000 };
        watchdog.Tick+=(sender,e)=>{
            watchdog.Stop();
            if(!readyForUse && !stopping) {Environment.ExitCode=11;Close();}
        };
        core.WebMessageReceived+=(sender,e)=>{
            if(stopping || !IsLocal(e.Source)) return;
            string message;
            try {message=e.TryGetWebMessageAsString();} catch(ArgumentException) {return;}
            if(message=="riverline-ready") {
                if(readyForUse) return;
                if(runtime==null || runtime.HasExited) {Environment.ExitCode=13; Close(); return;}
                readyForUse=true;watchdog.Stop();
                FinishStartup();
                // The editor handshake alone is not evidence the cover retired.
                if(!view.Visible || cover.Visible) {Environment.ExitCode=11;Close();return;}
                TracePhase("editor-ready");
                if(probeHome!=null) {
                    Environment.ExitCode=0;
                    BeginInvoke((Action)(()=>Close()));return;
                }
                runtime.Exited+=(o,args)=>{
                    if(stopping || IsDisposed || !IsHandleCreated) return;
                    try {BeginInvoke((Action)(()=>{
                        if(stopping) return;
                        Environment.ExitCode=13;
                        status.Text="本地服务意外退出。关闭窗口后将尝试恢复可用版本。";
                        status.Visible=true;
                    }));} catch(InvalidOperationException) {}
                };
                runtime.EnableRaisingEvents=true;
                updates=new DesktopUpdates(this,core);
                updates.Handle("ready");
            } else if(updates!=null && message!=null && message.StartsWith("notice-seen:",StringComparison.Ordinal)) {
                updates.MarkNoticeSeen(message.Substring("notice-seen:".Length));
            } else if(updates!=null && (message=="check" || message=="offline" || message=="download" || message=="revert"))
                updates.Handle(message);
        };
        watchdog.Start();
    }
#endif
    private string phase="not-started";
    private string childError="";

    private IndependentCpuDesktop() {
#if RIVERLINE_COMPACT_TRIAL
        #if RIVERLINE_UPDATES
        Text = "AskSolver";
#else
        Text = "AskSolver · CPU 试用版";
#endif
        WindowState = FormWindowState.Maximized;
#else
        Text = "AskSolver Workbench";
#endif
        Icon = System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath) ?? System.Drawing.SystemIcons.Application;
        Width = 1140; Height = 780;
        BackColor=StartupCover.WarmWhite;
        cover=new StartupCover(Icon) { Dock=DockStyle.Fill };
        cover.SetPhase(StartupPhase.StartingLocal);
        status.Text = "Starting local CPU workbench...";
        status.Dock = DockStyle.Top; status.Padding = new Padding(12); status.Height = 38;
        view.Dock = DockStyle.Fill;
        status.Visible=false; view.Visible=false;
        Controls.Add(view); Controls.Add(status); Controls.Add(cover);
#if RIVERLINE_QA
        string qa = Environment.GetEnvironmentVariable("RIVERLINE_DESKTOP_QA_HOME");
        if (!String.IsNullOrEmpty(qa) && Path.IsPathRooted(qa)) {
            WindowState=FormWindowState.Minimized;
            var timer=new System.Windows.Forms.Timer();
            timer.Interval=200;
            timer.Tick+=(sender,args)=>{
                if(File.Exists(Path.Combine(qa,"close.qa"))) {
                    File.Delete(Path.Combine(qa,"close.qa"));
                    timer.Stop(); timer.Dispose(); Close();
                }
            };
            timer.Start();
        }
#endif
#if RIVERLINE_UPDATES
        if(probeHome!=null) {ShowInTaskbar=false;Opacity=0;}
#endif
        Shown += async (sender, args) => await Welcome();
        FormClosed += (sender, args) => StopRuntime();
    }

    [STAThread] private static void Main() {
#if RIVERLINE_UPDATES
        var cmd=Environment.GetCommandLineArgs();
        if(cmd.Length==3 && cmd[1]=="--probe" &&
           System.Text.RegularExpressions.Regex.IsMatch(cmd[2],@"\Aprobe-[0-9a-f]{32}\z")) {
            Environment.ExitCode=12;
            probeHome=Path.Combine(UpdateStore.Root,cmd[2]);
            UpdateStore.Local(probeHome);
        }
#endif
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
#if RIVERLINE_COMPACT_TRIAL
        Func<bool> retry=DesktopInstance.PromptRetry;
#if RIVERLINE_UPDATES
        if(probeHome!=null) retry=null;
#endif
        using(var single=DesktopInstance.Acquire(@"Local\Riverline.CpuS3Trial",retry)){
            if(single==null) return;
            Application.Run(new IndependentCpuDesktop());
        }
#else
        Application.Run(new IndependentCpuDesktop());
#endif
    }

    private static string Quoted(string value) {
        if (value.IndexOf('"') >= 0 || value.EndsWith("\\")) throw new IOException("Unsafe startup path.");
        return "\"" + value + "\"";
    }
    private static string RequireFile(string path) {
        if (!File.Exists(path)) throw new FileNotFoundException("The CPU workbench payload is incomplete.");
        return path;
    }
    private static string Home() {
#if RIVERLINE_UPDATES
        if(probeHome!=null) return probeHome;
#endif
#if RIVERLINE_QA
        string q = Environment.GetEnvironmentVariable("RIVERLINE_DESKTOP_QA_HOME");
        if (!String.IsNullOrEmpty(q) && Path.IsPathRooted(q)) return Path.GetFullPath(q);
#endif
#if RIVERLINE_COMPACT_TRIAL
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Riverline","CpuS3Trial");
#elif RIVERLINE_PRODUCT
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Riverline", "OriginalWorkbench");
#else
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Riverline", "CPUWorkbench");
#endif
    }
    // Never accept caller-provided external destinations. The official-site intent
    // is finite and shares the exact locale allowlist with the legacy popup route.
    internal const string OfficialSite="https://tyrant-yun.github.io/AskSolver/";
    internal const string OfficialSiteEnglish="https://tyrant-yun.github.io/AskSolver/en/";
    internal const string KnownIssues=OfficialSite+"known-issues/";
    internal const string KnownIssuesEnglish=OfficialSiteEnglish+"known-issues/";
    internal static bool OpenOfficialSite(bool local,bool userGesture,string requested,Action<string> launch) {
        if(!local || !userGesture) return false;
        if(String.Equals(requested,OfficialSite,StringComparison.Ordinal)) {launch(OfficialSite);return true;}
        if(String.Equals(requested,OfficialSiteEnglish,StringComparison.Ordinal)) {launch(OfficialSiteEnglish);return true;}
        if(String.Equals(requested,KnownIssues,StringComparison.Ordinal)) {launch(KnownIssues);return true;}
        if(String.Equals(requested,KnownIssuesEnglish,StringComparison.Ordinal)) {launch(KnownIssuesEnglish);return true;}
        return false;
    }
    internal static string OfficialSiteIntent(string message) {
        if(message=="asksolver-official-site:zh-CN") return OfficialSite;
        if(message=="asksolver-official-site:en") return OfficialSiteEnglish;
        if(message=="asksolver-known-issues:zh-CN") return KnownIssues;
        if(message=="asksolver-known-issues:en") return KnownIssuesEnglish;
        return null;
    }
    internal static async Task AttachOfficialSite(CoreWebView2 core,Func<string,bool> isLocal,Func<bool> stopping,Action<string> launch) {
        core.NewWindowRequested += (o,args) => {
            args.Handled=true;
            OpenOfficialSite(isLocal(core.Source),args.IsUserInitiated,args.Uri,launch);
        };
        // NewWindowRequested is not the primary path: WebView pop-up policies and
        // locale selection may change. Trusted product clicks send a fixed intent.
        core.WebMessageReceived += (o,args) => {
            if(!isLocal(args.Source) || stopping()) return;
            string message;
            try {message=args.TryGetWebMessageAsString();} catch(ArgumentException) {return;}
            var site=OfficialSiteIntent(message);
            if(site!=null) launch(site);
        };
        await core.AddScriptToExecuteOnDocumentCreatedAsync("window.asksolverOfficialSiteBridge=true;window.asksolverKnownIssuesBridge=true;");
    }
    internal static string OfficialSiteOpenFailureText(string url) {
        return url==OfficialSiteEnglish || url==KnownIssuesEnglish
            ? "Could not open your default browser. Open this address manually:\n"+url+"\nPress Ctrl+C to copy this message."
            : "无法打开默认浏览器。请在浏览器中访问：\n"+url+"\n可按 Ctrl+C 复制本提示。";
    }
    private void LaunchOfficialSite(string url) {
        try {
            using(var process=Process.Start(new ProcessStartInfo(url){UseShellExecute=true})) {}
            return;
        } catch(System.ComponentModel.Win32Exception) {
            // No registered browser or a Windows shell failure.
        } catch(InvalidOperationException) {
            // The shell did not accept the operation.
        }
        MessageBox.Show(this,OfficialSiteOpenFailureText(url),"AskSolver",MessageBoxButtons.OK,MessageBoxIcon.Information);
    }
    private bool IsLocal(string raw) {
        Uri uri;
        return Uri.TryCreate(raw, UriKind.Absolute, out uri) && uri.Scheme == "http" &&
            uri.Host == "127.0.0.1" && loopback != null && uri.Port == loopback.Port &&
            String.IsNullOrEmpty(uri.UserInfo);
    }

    private async Task Welcome() {
        try {
            string app = AppDomain.CurrentDomain.BaseDirectory;
            string home = Home();
            Directory.CreateDirectory(home);
            diagnostics=Path.Combine(home,"last-start.txt");
            try { File.WriteAllText(WebViewStartupReport.DiagnosticsPath(diagnostics),""); } catch(IOException) {} catch(UnauthorizedAccessException) {}
            Mark("desktop-start");
            TracePhase("desktop-pid:"+Process.GetCurrentProcess().Id);
            cover.SetPhase(StartupPhase.StartingLocal);
            string engine = Path.Combine(app, "native");
#if RIVERLINE_PARALLEL_CPU
            RequireFile(Path.Combine(engine, "riverline-solver.exe"));
            RequireFile(Path.Combine(engine, "query-session.exe"));
            RequireFile(Path.Combine(engine, "solver-manifest.json"));
            const string cpuSchema = "riverline-parallel-launch/1";
#else
            RequireFile(Path.Combine(engine, "riverline-independent.exe"));
            RequireFile(Path.Combine(engine, "independent-solver-manifest.json"));
            const string cpuSchema = "riverline-independent-review-launch/1";
#endif
            session = Path.Combine(home, "session-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(session);
            string ready = Path.Combine(session, "port.txt");
            string config = Path.Combine(home, "startup-" + Guid.NewGuid().ToString("N") + ".json");
            var doc = new { schema = cpuSchema, profile = "cpu-desktop",
                installRoot = Path.GetFullPath(engine),
                pin = new { sourceCommit = DesktopBuildPin.SourceCommit, manifestSha256 = DesktopBuildPin.ManifestSha256 }};
            File.WriteAllText(config, new JavaScriptSerializer().Serialize(doc), new UTF8Encoding(false));
#if RIVERLINE_PRODUCT
            const string launchFlag = " --independent-product-config ";
#else
            const string launchFlag = " --independent-review-config ";
#endif
            var start = new ProcessStartInfo(RequireFile(Path.Combine(app, "node.exe")),
                Quoted(RequireFile(Path.Combine(app, "server.mjs"))) +
                launchFlag + Quoted(config) + " --desktop-ready-file " + Quoted(ready));
            start.WorkingDirectory = app; start.UseShellExecute = false; start.CreateNoWindow = true;
            start.RedirectStandardInput = true; start.RedirectStandardOutput = true; start.RedirectStandardError = true;
            start.EnvironmentVariables["ASKSOLVER_DESKTOP_UI_CULTURE"] = System.Globalization.CultureInfo.CurrentUICulture.Name;
            start.EnvironmentVariables.Remove("NODE_OPTIONS");
            start.EnvironmentVariables.Remove("NODE_PATH");
            foreach (string key in new[]{"DATA","WORKSPACE","PORT","STUDY_CONFIG",
                "SOLVER_LIBRARY_DIR","SOLVER_DIR","LOCAL_HU_DATA"}) {
                start.EnvironmentVariables.Remove("ASKSOLVER_"+key);
                start.EnvironmentVariables.Remove("RIVERLINE_"+key);
            }
            runtime = Process.Start(start);
            if (runtime == null) throw new InvalidOperationException("Could not start the local runtime.");
            runtime.ErrorDataReceived+=(sender,args)=>{
                if(!String.IsNullOrEmpty(args.Data)) {
                    string next=childError + "\n" + args.Data;
                    childError=next.Substring(Math.Max(0,next.Length-2300));
                }
            };
            runtime.BeginOutputReadLine(); runtime.BeginErrorReadLine();
            Mark("local-child-started");
            var clock = Stopwatch.StartNew();
            int port=0;
            while (clock.ElapsedMilliseconds < 15000) {
                if (stopping || runtime.HasExited) throw new InvalidOperationException("The local CPU runtime exited before connecting.");
                if (File.Exists(ready) && Int32.TryParse(File.ReadAllText(ready),out port) && port >= 1024 && port <=65535) break;
                await Task.Delay(80);
            }
            if (port < 1024 || clock.ElapsedMilliseconds >= 15000) throw new TimeoutException("CPU workbench startup timed out.");
            loopback = new Uri("http://127.0.0.1:" + port.ToString());
            try { File.Delete(config); } catch (IOException) {}
            // Do not inherit arbitrary WebView process/debugging overrides.
            foreach(System.Collections.DictionaryEntry pair in Environment.GetEnvironmentVariables()) {
                string key=(string)pair.Key;
                if(key.StartsWith("WEBVIEW2_",StringComparison.OrdinalIgnoreCase))
                    Environment.SetEnvironmentVariable(key,null);
            }
            Mark("pinned-runtime-ready; preparing WebView2");
            cover.SetPhase(StartupPhase.PreparingBrowser);
            await EnsureWebViewRuntime(app);
            Mark("webview-runtime-present");
            if(stopping) return;
            var options = new CoreWebView2EnvironmentOptions();
#if RIVERLINE_QA
            int cdpPort;
            if (Int32.TryParse(Environment.GetEnvironmentVariable("RIVERLINE_DESKTOP_QA_CDP"),out cdpPort)
                && cdpPort > 1024 && cdpPort <= 65535)
                options.AdditionalBrowserArguments = "--remote-debugging-address=127.0.0.1 --remote-debugging-port=" + cdpPort;
#endif
            var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(home,"webview"),options);
            await view.EnsureCoreWebView2Async(env);
            Mark("webview-initialized");
            var core=view.CoreWebView2;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreHostObjectsAllowed = false;
            core.NavigationStarting += (o, args) => { if(!IsLocal(args.Uri)) args.Cancel = true; };
            core.FrameNavigationStarting += (o,args) => { if(!IsLocal(args.Uri)) args.Cancel = true; };
            await AttachOfficialSite(core,IsLocal,()=>stopping,LaunchOfficialSite);
            core.PermissionRequested += (o,args) => { args.State = CoreWebView2PermissionState.Deny; };
            core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
            core.WebResourceRequested += (o,args) => {
                if (!IsLocal(args.Request.Uri))
                    args.Response = env.CreateWebResourceResponse(null,403,"Offline workbench","Content-Type: text/plain");
            };
#if RIVERLINE_UPDATES
            await core.AddScriptToExecuteOnDocumentCreatedAsync("window.riverlineUpdates=true;");
            AttachUpdates(core);
#endif
            cover.SetPhase(StartupPhase.OpeningEditor);
            Mark("navigating");
            core.NavigationCompleted += (o,args)=>{
#if RIVERLINE_PRODUCT
                Mark(args.IsSuccess?"offline-page-loaded:"+core.Source:"offline-page-failed");
#else
                Mark(args.IsSuccess?"offline-page-loaded":"offline-page-failed");
#endif
                if(!args.IsSuccess) {
                    cover.Visible=false;
                    status.Text=StartupCover.Chinese?"无法打开本地研究工作台。":"Could not open the local research workbench.";
                    status.Visible=true;
                }
#if !RIVERLINE_UPDATES
                else FinishStartup();
#endif
            };
#if RIVERLINE_PRODUCT
#if RIVERLINE_COMPACT_TRIAL
            core.Navigate(new Uri(loopback, "/solver/real?new=1").ToString());
#else
            core.Navigate(new Uri(loopback, "/solver/real").ToString());
#endif
#else
            core.Navigate(loopback.ToString());
#endif
        } catch(Exception error) {
            var webViewFailure=error as WebViewStartupFailure;
            if(webViewFailure==null && phase=="webview-runtime-present") {
                TracePhase("webview-initialize-error:"+error.GetType().Name+":"+WebViewStartupFailureCode.Hex(error.HResult));
                webViewFailure=new WebViewStartupFailure("runtime-initialize-failed");
            }
            Mark("startup-failed:"+phase+":"+error.GetType().Name+":"+error.Message+":"+childError);
            cover.Visible=false;
            status.Text=webViewFailure!=null?WebViewStartupReport.UserMessage(webViewFailure.Code,StartupCover.Chinese):
                (StartupCover.Chinese?"无法启动工作台，请检查本地程序。":"Could not start the workbench. Verify the local application.");
            status.Visible=true;
            StopRuntime();
#if RIVERLINE_UPDATES
            // The bootstrap waits for this child to exit before attempting rollback.
            // Never display a synchronous dialog in a pre-ready update child.
            if(!readyForUse) {
                Environment.ExitCode=WebViewStartupReport.ChildExitCode(webViewFailure==null?null:webViewFailure.Code,probeHome!=null);
                Close();
            }
#else
            if(webViewFailure!=null && !IsDisposed && !Disposing) WebViewStartupReport.Show(webViewFailure.Code,diagnostics);
#endif
        }
    }
    private void FinishStartup() {
        if(stopping) return;
        cover.Visible=false;
        view.Visible=true;
    }
    private void Mark(string value) {
        phase=value;
        if(diagnostics!=null) try {
            File.WriteAllText(diagnostics,value);
            TracePhase(value.StartsWith("startup-failed:",StringComparison.Ordinal)?"startup-failed":
                value.StartsWith("offline-page-loaded:",StringComparison.Ordinal)?"offline-page-loaded":value);
        } catch(IOException) {} catch(UnauthorizedAccessException) {}
    }
    private void TracePhase(string value) {
        if(diagnostics!=null) try {
            File.AppendAllText(WebViewStartupReport.DiagnosticsPath(diagnostics),
                startupClock.ElapsedMilliseconds+"\t"+value+Environment.NewLine);
        } catch(IOException) {} catch(UnauthorizedAccessException) {}
    }
    private async Task EnsureWebViewRuntime(string app) {
        var before=WebViewDependencyState.Probe();
        TracePhase("webview-probe-before:"+before.Describe());
        string installer=Path.Combine(app,"webview2-runtime-x64.exe");
        string action=WebViewStartupFailureCode.BeforeInstall(before,File.Exists(installer));
        if(action==null) return;
        if(action!="install") throw new WebViewStartupFailure(action);
        cover.SetPhase(StartupPhase.InstallingBrowser);
        Mark("webview-install-started");
        var start=new ProcessStartInfo(installer,"/silent /install"){
            UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=app
        };
        Process process;
        try { process=Process.Start(start); }
        catch(System.ComponentModel.Win32Exception ex) {
            TracePhase("webview-installer-start-error:"+WebViewStartupFailureCode.Hex(ex.NativeErrorCode));
            throw new WebViewStartupFailure(ex.NativeErrorCode==5?"installer-access-denied":"installer-start-failed");
        }
        if(process==null) throw new WebViewStartupFailure("installer-start-failed");
        using(process) {
            bool done=await Task.Run(()=>process.WaitForExit(150000));
            TracePhase(done?"webview-installer-exit:"+WebViewStartupFailureCode.Hex(process.ExitCode):"webview-installer-timeout");
            var after=WebViewDependencyState.Probe();
            TracePhase("webview-probe-after:"+after.Describe());
            string failure=WebViewStartupFailureCode.AfterInstall(done,done?(int?)process.ExitCode:null,after);
            if(failure!=null) throw new WebViewStartupFailure(failure);
        }
    }
    private void StopRuntime() {
        if (stopping) return;
        stopping=true;
#if RIVERLINE_UPDATES
        if(watchdog!=null) watchdog.Dispose();
#endif
        if(runtime==null) return;
        using(runtime) {
            try { RuntimeShutdown.Stop(runtime); }
            catch(InvalidOperationException) { }
            catch(System.ComponentModel.Win32Exception) { }
        }
    }
}

internal static class RuntimeShutdown {
    internal static void Stop(Process child) {
        if(child.HasExited) return;
        // The child also handles EOF. A broken pipe must not skip the exit wait.
        try { child.StandardInput.WriteLine("close"); }
        catch(IOException) { }
        catch(InvalidOperationException) { }
        try { child.StandardInput.Close(); }
        catch(IOException) { }
        catch(InvalidOperationException) { }
#if RIVERLINE_COMPACT_TRIAL
        const int timeout=30000;
#else
        const int timeout=5000;
#endif
        if(!child.WaitForExit(timeout)) {
            child.Kill();
            child.WaitForExit(1000);
        }
    }
}

internal sealed class WebViewStartupFailure : Exception {
    internal readonly string Code;
    internal WebViewStartupFailure(string code) : base(code) { Code=code; }
}

internal sealed class WebViewDependencyState {
    internal string Version;
    internal string RegisteredVersion;
    internal string SdkError;
    internal bool Available { get { return !String.IsNullOrEmpty(Version); } }
    internal string Describe() {
        return "available="+Available+";version="+(Version??"-")+";registered="+(RegisteredVersion??"-")+";sdk="+(SdkError??"-");
    }
    internal static WebViewDependencyState Probe() {
        var state=new WebViewDependencyState();
        try {state.Version=CoreWebView2Environment.GetAvailableBrowserVersionString();}
        catch(Exception ex) {
            state.SdkError=ex.GetType().Name+":"+WebViewStartupFailureCode.Hex(ex.HResult);
        }
        // This is only diagnostic evidence: a registered pv does not prove a usable runtime.
        foreach(var hive in new[]{Microsoft.Win32.RegistryHive.LocalMachine,Microsoft.Win32.RegistryHive.CurrentUser})
            foreach(var registryView in new[]{Microsoft.Win32.RegistryView.Registry32,Microsoft.Win32.RegistryView.Registry64})
                try {
                    using(var root=Microsoft.Win32.RegistryKey.OpenBaseKey(hive,registryView))
                    using(var key=root.OpenSubKey(@"SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}")) {
                        var pv=key==null?null:key.GetValue("pv") as string;
                        System.Version parsed;
                        if(System.Version.TryParse(pv,out parsed) && parsed.Major>0) {
                            System.Version previous;
                            if(!System.Version.TryParse(state.RegisteredVersion,out previous)||parsed>previous) state.RegisteredVersion=parsed.ToString();
                        }
                    }
                } catch(System.Security.SecurityException) {} catch(UnauthorizedAccessException) {} catch(IOException) {}
        return state;
    }
}

internal static class WebViewStartupFailureCode {
    internal static string Hex(int code) {return "0x"+unchecked((uint)code).ToString("X8");}
    internal static string BeforeInstall(WebViewDependencyState state,bool bundledInstaller) {
        if(state.Available) return null;
        if(state.SdkError!=null && !state.SdkError.StartsWith("WebView2RuntimeNotFoundException:",StringComparison.Ordinal)) return "runtime-probe-failed";
        if(bundledInstaller) return "install";
        return String.IsNullOrEmpty(state.RegisteredVersion)?"runtime-missing":"runtime-registered-unavailable";
    }
    internal static string AfterInstall(bool completed,int? exitCode,WebViewDependencyState state) {
        if(!completed) return "installer-timeout";
        // An installer status is not evidence. Never accept an unavailable SDK; a working SDK is sufficient.
        if(state.Available) return null;
        uint code=unchecked((uint)(exitCode??-1));
        if(code==0x8004090d) return "installer-newer-version-present";
        if(code==5 || code==0x80070005) return "installer-access-denied";
        if(code==0x80040902) return "installer-setup-failed";
        return code==0?"installer-completed-runtime-unavailable":"installer-failed";
    }
}
