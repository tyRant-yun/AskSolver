using System;
using System.IO;
using System.Net;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

internal sealed class DesktopUpdates {
    private const string Feed="https://api.github.com/repos/tyRant-yun/riverline/releases?per_page=15";
    private const string Assets="https://github.com/tyRant-yun/riverline/releases/download/";
    private readonly Form owner;
    private readonly CoreWebView2 web;
    private bool busy;
    private UpdateTicket offer;
    private sealed class Asset { public string name {get;set;} }
    private sealed class Release {
        public string tag_name {get;set;}
        public bool draft {get;set;}
        public Asset[] assets {get;set;}
    }
    internal DesktopUpdates(Form form,CoreWebView2 core) {owner=form;web=core;}
    private void Notify(string text) {
        if(owner.IsDisposed || owner.Disposing) return;
        try {web.PostWebMessageAsString("update:"+text);}
        catch(InvalidOperationException) {} catch(System.Runtime.InteropServices.COMException) {}
    }
    private static void Download(string url,Stream output,long limit,int seconds) {
        var until=DateTime.UtcNow.AddSeconds(seconds);
        for(int i=0;i<5;i++) {
            var uri=new Uri(url);
            if(uri.Scheme!="https" || !uri.IsDefaultPort || uri.UserInfo!="" ||
              (uri.Host!="api.github.com" && uri.Host!="github.com" &&
               uri.Host!="release-assets.githubusercontent.com" && uri.Host!="objects.githubusercontent.com"))
                throw new InvalidDataException();
            var request=(HttpWebRequest)WebRequest.Create(uri);
            request.UserAgent="Riverline-Windows-Update/1";
            request.AllowAutoRedirect=false;
            request.Timeout=12000;request.ReadWriteTimeout=15000;
            using(var response=(HttpWebResponse)request.GetResponse()) {
                if((int)response.StatusCode>=300 && (int)response.StatusCode<400) {
                    url=new Uri(uri,response.Headers["Location"]).AbsoluteUri; continue;
                }
                if(response.StatusCode!=HttpStatusCode.OK || response.ContentLength>limit) throw new InvalidDataException();
                using(var input=response.GetResponseStream()) {
                    byte[] buffer=new byte[65536];
                    int n;
                    while((n=input.Read(buffer,0,buffer.Length))>0) {
                        limit-=n;
                        if(limit<0 || DateTime.UtcNow>until) throw new IOException();
                        output.Write(buffer,0,n);
                    }
                }
                return;
            }
        }
        throw new IOException();
    }
    private static string Read(string url,int limit) {
        using(var output=new MemoryStream()) {
            Download(url,output,limit,20);
            return Encoding.UTF8.GetString(output.ToArray());
        }
    }
    private static UpdateTicket Find(int floor) {
        ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
        var releases=new JavaScriptSerializer().Deserialize<Release[]>(Read(Feed,1024*1024));
        UpdateTicket best=null;
        int count=0;
        foreach(var r in releases) {
            if(r.draft || r.assets==null || String.IsNullOrEmpty(r.tag_name) ||
                !Array.Exists(r.assets,a=>a.name=="Riverline-win-x64.ticket") ||
                !Array.Exists(r.assets,a=>a.name=="Riverline-win-x64.zip")) continue;
            if(++count>4) break;
            var t=UpdateTicket.Parse(Read(Assets+Uri.EscapeDataString(r.tag_name)+"/Riverline-win-x64.ticket",8192));
            if(t.Tag==r.tag_name && t.Serial>floor) {best=t;floor=t.Serial;}
        }
        return best;
    }
    private static void Stage(UpdateTicket t) {
        string dest=UpdateStore.Package(t), temp=Path.Combine(UpdateStore.Root,Guid.NewGuid().ToString("N")+".part");
        if(new DriveInfo(Path.GetPathRoot(temp)).AvailableFreeSpace<t.Bytes+850L*1024*1024)
            throw new IOException();
        try {
            using(var zip=new FileStream(temp,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None)) {
                Download(Assets+t.Tag+"/Riverline-win-x64.zip",zip,t.Bytes,1200);
                zip.Flush(true);t.Authenticate(zip);
            }
            var state=UpdateStore.Load();
            if(state.Rollback || state.Pending!=null || t.Serial<=Math.Max(state.Highest,ReleasePin.Serial))
                throw new InvalidOperationException();
            if(File.Exists(dest)) {UpdateStore.Local(dest);File.Replace(temp,dest,null);}
            else File.Move(temp,dest);
            state.Pending=t.Wire;state.Highest=t.Serial;
            state.Save();
        } finally {if(File.Exists(temp)) File.Delete(temp);}
    }
    internal async void Handle(string message) {
        if(owner.IsDisposed) return;
        if(busy) {
            if(message!="ready") Notify("更新操作进行中，请稍后再试。");
            return;
        }
        busy=true;
        bool automatic=message=="ready";
        try {
            var state=UpdateStore.Load();
            if(automatic && state.Recovered) {
                state.Recovered=false;state.Save();
                Notify("已恢复可用版本，研究库保持原位。");return;
            }
            if(message=="offline") {
                if(MessageBox.Show(owner,state.Offline?"启用自动检查？每次启动后将访问 GitHub Releases。":"关闭自动检查？仍可手动检查更新。","自动检查设置",
                    MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes) return;
                state.Offline=!state.Offline;state.Save();
                Notify(state.Offline?"已关闭自动检查，仍可手动检查。":"已开启启动时自动检查。");return;
            }
            if(message=="revert") {
                if(state.Active==null) { Notify("当前使用内置版本。");return; }
                if(MessageBox.Show(owner,"下次启动时恢复上一个可用版本？当前计算将继续，研究库保持原位。","回退版本",
                    MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes) return;
                state.Rollback=true;state.Save();Notify("将在下次启动时恢复上一个版本。");return;
            }
            if(state.Rollback || state.Pending!=null) {
                Notify(state.Rollback?"已安排下次启动时回退。":"更新已就绪，下次启动时生效。");return;
            }
            if(automatic && state.Offline) return;
            if(message=="download" && offer!=null) {
                var t=offer;
                if(MessageBox.Show(owner,"从 GitHub 下载 "+t.Tag+"（"+((t.Bytes+1048575)/1048576)+" MiB）？\n下次启动时更新，当前工作不受影响。",
                    "Riverline 更新",MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes) return;
                Notify("正在下载 "+t.Tag+"，可以继续使用。");
                await Task.Run(()=>Stage(t));
                offer=null;
                Notify("更新已就绪，下次启动时生效。");return;
            }
            if(!automatic) Notify("正在检查 GitHub Releases…");
            offer=await Task.Run(()=>Find(Math.Max(state.Highest,ReleasePin.Serial)));
            if(offer!=null) Notify("offer:"+offer.Tag);
            else if(!automatic) Notify("暂无适用更新。");
        } catch(Exception) {
            if(!automatic && !owner.IsDisposed)
                Notify("更新未完成，请检查网络和可用空间。当前版本可继续使用。");
        } finally {busy=false;}
    }
}
