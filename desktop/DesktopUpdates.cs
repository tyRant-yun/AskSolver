using System;
using System.IO;
using System.Net;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

internal sealed class DesktopUpdates {
    private const string Feed="https://api.github.com/repos/tyRant-yun/AskSolver/releases?per_page=15";
    private const string Assets="https://github.com/tyRant-yun/AskSolver/releases/download/";
    private readonly Form owner;
    private readonly CoreWebView2 web;
    private bool busy;
    private UpdateTicket offer;
    private bool hasDelta;
    private string[] releaseSummary;
    // Release notes are descriptive metadata. The signed ticket still controls every download.
    internal static string[] Summary(string body) {
        var items=new System.Collections.Generic.List<string>();
        if(String.IsNullOrWhiteSpace(body)) return items.ToArray();
        if(body.Length>65536) body=body.Substring(0,65536);
        var lines=body.Split('\n');
        bool preferred=Array.Exists(lines,raw=> {
            var heading=raw.Trim().TrimStart('#').Trim();
            return raw.TrimStart().StartsWith("## ") && (heading=="中文" || heading=="简体中文");
        });
        bool include=!preferred;
        string category="";
        foreach(var raw in lines) {
            string line=raw.Trim();
            if(line.StartsWith("## ")) {
                string heading=line.Substring(3).Trim();
                if(heading=="中文" || heading=="简体中文") {include=true;category="";continue;}
                if(heading=="English" || heading.StartsWith("Verification",StringComparison.OrdinalIgnoreCase) ||
                   heading.Contains("核验") || heading.Contains("校验") || heading.Contains("构建") || heading.Contains("兼容性")) {
                    include=false; category=""; continue;
                }
                if(preferred) {include=false;category="";continue;}
                include=true;category=Category(heading);continue;
            }
            if(line.StartsWith("### ")) {category=Category(line.Substring(4).Trim());continue;}
            if(!include || !(line.StartsWith("- ") || line.StartsWith("* "))) continue;
            line=line.Substring(2).Replace("**","").Trim();
            if(line.Length<5 || line.Contains("://") || line.IndexOfAny(new char[]{'`','<','>','[',']','|'})>=0 ||
               Array.Exists(line.ToCharArray(),c=>Char.IsControl(c) || Char.GetUnicodeCategory(c)==System.Globalization.UnicodeCategory.Format)) continue;
            if(category!="" && !line.StartsWith(category+"：") && !line.StartsWith(category+":")) line=category+"："+line;
            if(line.Length>120) {
                int end=119;
                if(Char.IsHighSurrogate(line[end-1])) end--;
                line=line.Substring(0,end)+"…";
            }
            if(!items.Contains(line)) items.Add(line);
            if(items.Count==5) break;
        }
        return items.ToArray();
    }
    private static string Category(string heading) {
        switch(heading) {
            case "新增": case "新功能": case "Added": return "新增";
            case "修复": case "Fixed": return "修复";
            case "体验": case "体验优化": case "Improved": return "体验";
            case "性能": case "Performance": return "性能";
            default: return "";
        }
    }
    private const string PreferenceKey=@"Software\AskSolver\PolicyV1\Interface";
    private const string NoticeKey="LastUpdateNotice";
    private static bool AlreadyShown(string version) {
        try {
            using(var key=Microsoft.Win32.Registry.CurrentUser.OpenSubKey(PreferenceKey))
                return key!=null && version==key.GetValue(NoticeKey) as string;
        } catch(System.Security.SecurityException) {} catch(UnauthorizedAccessException) {} catch(IOException) {}
        return false;
    }
    internal void MarkNoticeSeen(string version) {
        if(offer==null || offer.Tag!=version) return;
        // The WebView uses a fresh localhost port each launch. Origin storage cannot dedupe versions.
        try {
            // UI preferences never write the updater's pending/rollback state.
            using(var key=Microsoft.Win32.Registry.CurrentUser.CreateSubKey(PreferenceKey))
                if(key!=null) key.SetValue(NoticeKey,version,Microsoft.Win32.RegistryValueKind.String);
        } catch(System.Security.SecurityException) {} catch(IOException) {} catch(UnauthorizedAccessException) {}
    }
    private sealed class Asset { public string name {get;set;} }
    private sealed class Release {
        public string tag_name {get;set;}
        public string body {get;set;}
        public bool draft {get;set;}
        public bool? prerelease {get;set;}
        public Asset[] assets {get;set;}
    }
    // Visibility and stability are independent: an RC can also be marked as a normal release.
    internal static bool StableRelease(bool draft, bool? prerelease, string tag) {
        return !draft && prerelease==false && tag!=null && tag.Length<=60 &&
            System.Text.RegularExpressions.Regex.IsMatch(tag,@"\Av[0-9]+\.[0-9]+\.[0-9]+\z");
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
            request.UserAgent="AskSolver-Windows-Update/1";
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
    private UpdateTicket Find(int floor) {
        hasDelta=false;releaseSummary=null;
        ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
        var releases=new JavaScriptSerializer().Deserialize<Release[]>(Read(Feed,1024*1024));
        UpdateTicket best=null;
        int count=0;
        foreach(var r in releases) {
            if(r==null || !StableRelease(r.draft,r.prerelease,r.tag_name) || r.assets==null ||
                !Array.Exists(r.assets,a=>a.name=="AskSolver-policy-win-x64.ticket") ||
                !Array.Exists(r.assets,a=>a.name=="AskSolver-policy-win-x64.zip")) continue;
            if(++count>4) break;
            var t=UpdateTicket.Parse(Read(Assets+Uri.EscapeDataString(r.tag_name)+"/AskSolver-policy-win-x64.ticket",8192));
            if(t.Tag==r.tag_name && t.Serial>floor) {
                best=t;floor=t.Serial;releaseSummary=Summary(r.body);
                hasDelta=Array.Exists(r.assets,a=>a.name=="AskSolver-policy-win-x64.delta.ticket") &&
                    Array.Exists(r.assets,a=>a.name=="AskSolver-policy-win-x64.delta");
            }
        }
        return best;
    }
    private static UpdateDelta FindDelta(UpdateTicket target, UpdateStore state) {
        try {
            var delta=UpdateDelta.Parse(Read(Assets+target.Tag+"/AskSolver-policy-win-x64.delta.ticket",8192),target);
            var path=delta.Source(state);
            if(path!=null && File.Exists(path)) return delta;
        } catch(Exception) {
            // An optional, missing or invalid delta never invalidates a signed full offer.
        }
        return null;
    }
    private static void Stage(UpdateTicket t,UpdateDelta delta) {
        UpdateStage.Apply(t,delta,(name,stream,limit)=>Download(Assets+t.Tag+"/"+name,stream,limit,1200));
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
                var delta=hasDelta ? await Task.Run(()=>FindDelta(t,state)) : null;
                if(owner.IsDisposed || owner.Disposing) return;
                string size=(t.Bytes/1048576.0).ToString("0.00")+" MiB";
                string description=delta==null ? "完整包 "+size :
                    "增量包 "+(delta.Patch.Bytes/1048576.0).ToString("0.00")+" MiB，完整包 "+size;
                if(MessageBox.Show(owner,"从 GitHub 下载 "+t.Tag+"（"+description+"）？\n下次启动时更新，当前工作不受影响。",
                    "AskSolver 更新",MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes) return;
                Notify("正在下载 "+t.Tag+"，可以继续使用。");
                bool retryFull=false;
                try {await Task.Run(()=>Stage(t,delta));}
                catch(Exception) {
                    if(delta==null || owner.IsDisposed || owner.Disposing) throw;
                    hasDelta=false;
                    if(MessageBox.Show(owner,"增量更新未完成，改为下载已签名的完整包（"+size+"）？",
                        "AskSolver 更新",MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes) {
                        Notify("未切换版本。下次可重新检查更新。");return;
                    }
                    retryFull=true;
                }
                if(retryFull) await Task.Run(()=>Stage(t,null));
                offer=null;Notify("clear-offer");
                Notify("更新已就绪，下次启动时生效。");return;
            }
            if(!automatic) Notify("正在检查 GitHub Releases…");
            offer=await Task.Run(()=>Find(Math.Max(state.Highest,ReleasePin.Serial)));
            if(offer!=null) {
                var t=offer;
                var delta=hasDelta ? await Task.Run(()=>FindDelta(t,state)) : null;
                // Preview is a quote from verified tickets, not authorization to download.
                // Recheck transport eligibility on click and retain native fallback consent.
                Notify("offer2:"+new JavaScriptSerializer().Serialize(new {
                    version=t.Tag, kind=delta==null?"full":"delta", bytes=delta==null?t.Bytes:delta.Patch.Bytes,
                    notes=releaseSummary!=null && releaseSummary.Length>0?releaseSummary[0]:null, changes=releaseSummary,
                    manual=!automatic, seen=AlreadyShown(t.Tag)
                }));
            } else if(!automatic) {
                Notify("clear-offer"); Notify("暂无适用更新。");
            }
        } catch(Exception) {
            if(!automatic && !owner.IsDisposed)
                Notify("更新未完成，请检查网络和可用空间。当前版本可继续使用。");
        } finally {busy=false;}
    }
}
