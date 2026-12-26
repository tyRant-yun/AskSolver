using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.Windows.Forms;

internal static class DesktopInstance {
    internal static System.Threading.Mutex Acquire(string name,Func<bool> retry) {
        while(true) {
            bool first;
            var handle=new System.Threading.Mutex(true,name,out first);
            if(first) return handle;
            // Holding a second handle while prompting would keep the name alive after exit.
            handle.Dispose();
            if(retry==null || !retry()) return null;
        }
    }
    internal static string Message(bool zh) {
        return zh
            ? "AskSolver 正在运行或正在退出。\n\n要回到已打开的窗口，请选择“取消”，再从任务栏切换到 AskSolver。\n如果刚刚关窗，请等几秒，让保存完成，再选择“重试”。"
            : "AskSolver is open or still closing.\n\nTo return to the open window, choose Cancel and select AskSolver on the taskbar.\nIf you just closed it, wait a few seconds for saving to finish, then choose Retry.";
    }
    internal static bool PromptRetry() {
        return MessageBox.Show(Message(StartupCover.Chinese),"AskSolver",MessageBoxButtons.RetryCancel,
            MessageBoxIcon.Information,MessageBoxDefaultButton.Button2)==DialogResult.Retry;
    }
}

internal enum StartupPhase { Checking, Installing, TestingUpdate, StartingLocal, PreparingBrowser, InstallingBrowser, OpeningEditor }

// No percent is derived from elapsed time. The moving accent only indicates activity.
internal sealed class StartupCover : Control {
    internal static bool Chinese { get { return CultureInfo.CurrentUICulture.Name.StartsWith("zh", StringComparison.OrdinalIgnoreCase); } }
    internal static string Message(StartupPhase p, bool zh) {
        switch(p) {
            case StartupPhase.Checking: return zh ? "正在校验本地程序" : "Verifying local application";
            case StartupPhase.Installing: return zh ? "正在准备程序文件" : "Preparing application files";
            case StartupPhase.TestingUpdate: return zh ? "正在验证更新能否正常启动" : "Checking the updated version";
            case StartupPhase.StartingLocal: return zh ? "正在启动本地研究服务" : "Starting local research service";
            case StartupPhase.PreparingBrowser: return zh ? "正在准备界面组件" : "Preparing interface components";
            case StartupPhase.InstallingBrowser: return zh ? "首次安装 WebView2，可能需要一两分钟" : "Installing WebView2 for the first time; this can take a minute or two";
            default: return zh ? "正在打开研究工作台" : "Opening the research workbench";
        }
    }
    internal static readonly Color WarmWhite=Color.FromArgb(252,249,244);
    private static readonly Color Ink=Color.FromArgb(48,44,39), Accent=Color.FromArgb(220,96,63), Edge=Color.FromArgb(236,222,213);
    private readonly Icon icon;
    private readonly Timer timer;
    private StartupPhase phase;
    private int frame;
    internal StartupCover(Icon icon) {
        this.icon=icon;
        AccessibleName="AskSolver";
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw,true);
        BackColor=WarmWhite;
        timer=new Timer {Interval=40};
        timer.Tick+=(o,e)=>{if(Visible) {frame=(frame+1)%100; Invalidate();}};
        if(Visible) timer.Start();
    }
    protected override void OnVisibleChanged(EventArgs e) {
        base.OnVisibleChanged(e);
        if(timer!=null) {if(Visible) timer.Start();else timer.Stop();}
    }
    internal void SetPhase(StartupPhase next) {
        phase=next;AccessibleDescription=Message(phase,Chinese);Invalidate();
    }
    protected override void Dispose(bool disposing) { if(disposing) timer.Dispose();base.Dispose(disposing); }
    protected override void OnPaint(PaintEventArgs e) {
        base.OnPaint(e);
        var g=e.Graphics;g.SmoothingMode=SmoothingMode.AntiAlias;
        g.Clear(WarmWhite);
        float scale=Math.Max(0.55f, Math.Min(1.2f, Math.Min(ClientSize.Width / 500f, ClientSize.Height / 270f)));
        g.TranslateTransform(ClientSize.Width/2f,ClientSize.Height/2f);
        g.ScaleTransform(scale,scale);
        using(var title=new Font("Segoe UI",28,FontStyle.Bold))
        using(var body=new Font("Segoe UI",12,FontStyle.Regular))
        using(var ink=new SolidBrush(Ink))
        using(var accent=new SolidBrush(Accent))
        using(var edge=new SolidBrush(Edge))
        using(var center=new StringFormat {Alignment=StringAlignment.Center,LineAlignment=StringAlignment.Center}) {
            if(icon!=null) g.DrawIcon(icon,new Rectangle(-20,-87,40,40));
            g.DrawString("AskSolver",title,ink,new RectangleF(-235,-34,470,49),center);
            g.FillRectangle(edge,-106,34,212,3);
            float shift=(frame<50?frame:100-frame)*3f;
            g.FillRectangle(accent,-106+shift,34,62,3);
            g.DrawString(Message(phase,Chinese),body,ink,new RectangleF(-240,55,480,52),center);
        }
    }
}

internal sealed class StartupFeedback {
    private sealed class Session {
        internal volatile bool closing;
        internal volatile StartupPhase phase;
        internal System.Threading.Thread thread;
    }
    private Session active;
    internal void Show(StartupPhase phase) {
        if(active!=null) {active.phase=phase;return;}
        var s=new Session {phase=phase};
        active=s;
        s.thread=new System.Threading.Thread(()=>{
            try {
                using(var form=new Form {
                    Text="AskSolver", StartPosition=FormStartPosition.CenterScreen,
                    FormBorderStyle=FormBorderStyle.FixedSingle, ControlBox=false,
                    MaximizeBox=false, MinimizeBox=false, ClientSize=new Size(520,290),
                    BackColor=StartupCover.WarmWhite,
                    Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath) ?? SystemIcons.Application
                })
                using(var display=new StartupCover(form.Icon){Dock=DockStyle.Fill})
                using(var tick=new Timer {Interval=70}) {
                    form.Controls.Add(display);
                    display.SetPhase(s.phase);
                    StartupPhase previous=s.phase;
                    form.FormClosing+=(o,e)=>{if(!s.closing) e.Cancel=true;};
                    tick.Tick+=(o,e)=>{
                        if(s.closing) {tick.Stop();form.Close();return;}
                        if(previous!=s.phase) {previous=s.phase;display.SetPhase(previous);}
                    };
                    if(s.closing) return;
                    tick.Start();Application.Run(form);
                }
            } catch(Exception) { /* Feedback is optional. Verification is not. */ }
        });
        s.thread.IsBackground=true;s.thread.SetApartmentState(System.Threading.ApartmentState.STA);
        s.thread.Start();
    }
    internal void Stop() {
        var s=active;active=null;
        if(s==null) return;
        s.closing=true;
        s.thread.Join(250);
    }
}

internal static class WebViewStartupReport {
    // Stable desktop-to-bootstrap exit codes. A verification probe continues to use 11.
    private static readonly string[] Codes={
        "runtime-missing","runtime-registered-unavailable","installer-newer-version-present",
        "installer-access-denied","installer-timeout","installer-completed-runtime-unavailable",
        "installer-setup-failed","runtime-probe-failed","runtime-initialize-failed",
        "installer-start-failed","installer-failed"
    };
    internal static int ChildExitCode(string code,bool probe) {return probe||code==null?11:ExitCode(code);}
    internal static int ExitCode(string code) {
        int i=Array.IndexOf(Codes,code);
        return i<0?11:21+i;
    }
    internal static string Category(int exitCode) {
        int i=exitCode-21;
        return i>=0 && i<Codes.Length?Codes[i]:null;
    }
    internal static string DiagnosticsPath(string lastStartPath) {
        return string.IsNullOrEmpty(lastStartPath)?null:System.IO.Path.Combine(System.IO.Path.GetDirectoryName(lastStartPath),"startup-phases.txt");
    }
    internal static string UserMessage(string code,bool zh) {
        switch(code) {
         case "runtime-missing": return zh?"未检测到可用的 Microsoft Edge WebView2 运行时。":"Microsoft Edge WebView2 Runtime was not found.";
         case "runtime-registered-unavailable": return zh?"Windows 已登记 WebView2，但运行时无法被加载。请通过微软提供的安装程序修复或更新，勿卸载较新版本。":"Windows registers WebView2, but it cannot be loaded. Repair or update it using Microsoft's installer; do not remove a newer version.";
         case "installer-newer-version-present": return zh?"安装器检测到更高版本，拒绝降级，但当前 WebView2 仍不可用。请修复现有较新版本。":"The installer refused a downgrade because a newer WebView2 is present, but it is not usable. Repair the newer version.";
         case "installer-access-denied": return zh?"WebView2 安装程序访问被拒绝。请检查安装权限。":"WebView2 setup was denied access. Check installation permissions.";
         case "installer-timeout": return zh?"WebView2 安装未在限定时间内结束。请等待现有安装结束后再试，不要重复启动安装程序。":"WebView2 setup did not finish in time. Wait for the existing installation to finish before retrying.";
         case "installer-completed-runtime-unavailable": return zh?"安装程序返回成功，但 WebView2 仍无法加载。请修复运行时或查阅安装日志。":"Setup reported success, but WebView2 still cannot be loaded. Repair the runtime or inspect the setup logs.";
         case "installer-setup-failed": return zh?"WebView2 安装失败。请检查磁盘空间、安装目录权限和微软安装日志。":"WebView2 setup failed. Check available disk space, installation permissions and Microsoft's installer logs.";
         case "runtime-probe-failed": return zh?"WebView2 组件探测失败，可能是本地程序组件损坏。请重新安装 AskSolver 并查看启动诊断。":"WebView2 component detection failed. The installed application may be damaged. Reinstall AskSolver and inspect startup diagnostics.";
         case "runtime-initialize-failed": return zh?"WebView2 已检测到，但界面初始化失败。请修复运行时并查看启动诊断。":"WebView2 is detected but could not initialize the interface. Repair the runtime and inspect startup diagnostics.";
         default: return zh?"WebView2 安装程序启动或运行失败。":"WebView2 setup could not start or failed.";
        }
    }
    internal static void Show(string code,string lastStartPath) {
        bool zh=StartupCover.Chinese;
        string guidance=UserMessage(code,zh);
        if(code=="runtime-missing") guidance+="\n\n"+(zh?"可以安装微软官方 Evergreen Runtime（x64），或从产品发布页下载含运行时的 offline 版本。":"Install Microsoft's official Evergreen Runtime (x64), or use the offline package on the product Releases page.");
        if(code!="installer-timeout") guidance+="\n\n"+(zh?"修复后重新打开 AskSolver。":"Reopen AskSolver after repair.");
        guidance+="\nhttps://developer.microsoft.com/microsoft-edge/webview2/\nhttps://github.com/tyRant-yun/AskSolver/releases/latest";
        string path=DiagnosticsPath(lastStartPath);
        if(path!=null && System.IO.File.Exists(path))
            guidance+="\n\n"+(zh?"启动诊断：":"Startup diagnostics: ")+path;
        guidance+="\n"+(zh?"错误：":"Error: ")+code;
        MessageBox.Show(guidance,zh?"AskSolver · WebView2 启动失败":"AskSolver · WebView2 startup failed",MessageBoxButtons.OK,MessageBoxIcon.Warning);
    }
}
