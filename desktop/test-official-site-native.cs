using System;
using System.IO;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Threading.Tasks;
class OfficialSiteNativeProbe : Form {
    private readonly WebView2 view=new WebView2();
    [STAThread] public static void Main(string[] args){
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new OfficialSiteNativeProbe(args));
    }
    OfficialSiteNativeProbe(string[] args) {
        string origin=args[0],profile=args[1],log=args[2], port=args[3], mode=args[4];
        Width=1200; Height=850; ShowInTaskbar=false; Opacity=0;
        view.Dock=DockStyle.Fill; Controls.Add(view);
        Shown+=async(sender,e)=>{
            try {
                var env=await CoreWebView2Environment.CreateAsync(null,profile,new CoreWebView2EnvironmentOptions("--remote-debugging-address=127.0.0.1 --remote-debugging-port="+port));
                await view.EnsureCoreWebView2Async(env);
                CoreWebView2 core=view.CoreWebView2;
                Func<string,bool> local=url=>url!=null && url.StartsWith(origin+"/",StringComparison.Ordinal);
                core.NavigationStarting += (o,a)=> { if(!local(a.Uri)) a.Cancel=true; };
                core.NewWindowRequested += (o,a)=>File.AppendAllText(log,"POPUP "+a.Uri+" user="+a.IsUserInitiated+"\n");
                core.WebMessageReceived+=(o,a)=>{try{File.AppendAllText(log,"MESSAGE "+a.Source+" "+a.TryGetWebMessageAsString()+"\n");}catch(ArgumentException){}};
                Action<string> handoff=url=>File.AppendAllText(log,"HANDOFF "+url+"\n");
                if(mode=="baseline"){
                    // Exact v0.3.5 handler from tag 419d493 (actual native/WebView2 event).
                    core.NewWindowRequested += (o,a)=>{
                        a.Handled=true;
                        if(local(core.Source)&&a.IsUserInitiated&&String.Equals(a.Uri,"https://tyrant-yun.github.io/AskSolver/",StringComparison.Ordinal))
                            handoff("https://tyrant-yun.github.io/AskSolver/");
                    };
                }else{
                    await IndependentCpuDesktop.AttachOfficialSite(core,local,()=>false,handoff);
                }
                core.Navigate(origin+"/solver/real");
            }catch(Exception ex){File.AppendAllText(log,"ERROR "+ex.ToString()+"\n");Close();}
        };
    }
}