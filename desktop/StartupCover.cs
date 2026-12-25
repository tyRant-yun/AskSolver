using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.Windows.Forms;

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
