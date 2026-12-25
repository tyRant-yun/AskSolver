// Compile alongside IndependentCpuDesktop.cs with its pinned WebView2 references;
// /main:OfficialSiteTest exercises dispatch only and never launches the system browser.
using System;
internal static class OfficialSiteTest {
    public static int Main() {
        int launches=0;
        Action<string> open=url=>{
            if(url!=IndependentCpuDesktop.OfficialSite && url!=IndependentCpuDesktop.OfficialSiteEnglish && url!=IndependentCpuDesktop.KnownIssues && url!=IndependentCpuDesktop.KnownIssuesEnglish) throw new Exception("Unexpected destination.");
            launches++;
        };
        IndependentCpuDesktop.OpenOfficialSite(true,true,"https://tyrant-yun.github.io/AskSolver/",open);
        IndependentCpuDesktop.OpenOfficialSite(false,true,IndependentCpuDesktop.OfficialSite,open);
        IndependentCpuDesktop.OpenOfficialSite(true,false,IndependentCpuDesktop.OfficialSite,open);
        IndependentCpuDesktop.OpenOfficialSite(true,true,"https://tyrant-yun.github.io/",open);
        IndependentCpuDesktop.OpenOfficialSite(true,true,"http://127.0.0.1:63176/solver/real",open);
        IndependentCpuDesktop.OpenOfficialSite(true,true,IndependentCpuDesktop.OfficialSiteEnglish,open);
        IndependentCpuDesktop.OpenOfficialSite(true,true,IndependentCpuDesktop.OfficialSiteEnglish+"?x=1",open);
        IndependentCpuDesktop.OpenOfficialSite(true,true,IndependentCpuDesktop.OfficialSite+"evil",open);
        if(IndependentCpuDesktop.OfficialSiteIntent("asksolver-official-site:zh-CN")!=IndependentCpuDesktop.OfficialSite ||
           IndependentCpuDesktop.OfficialSiteIntent("asksolver-official-site:en")!=IndependentCpuDesktop.OfficialSiteEnglish ||
           IndependentCpuDesktop.OfficialSiteIntent("asksolver-official-site:https://evil.example/")!=null) throw new Exception("Unexpected native intent.");
        string en=IndependentCpuDesktop.OfficialSiteOpenFailureText(IndependentCpuDesktop.OfficialSiteEnglish);
        string zh=IndependentCpuDesktop.OfficialSiteOpenFailureText(IndependentCpuDesktop.OfficialSite);
        if(!en.StartsWith("Could not") || !en.Contains(IndependentCpuDesktop.OfficialSiteEnglish) ||
           !zh.StartsWith("无法") || !zh.Contains(IndependentCpuDesktop.OfficialSite)) throw new Exception("Unusable localized fallback.");
        IndependentCpuDesktop.OpenOfficialSite(true,true,IndependentCpuDesktop.KnownIssues,open);
        IndependentCpuDesktop.OpenOfficialSite(true,true,IndependentCpuDesktop.KnownIssuesEnglish,open);
        IndependentCpuDesktop.OpenOfficialSite(true,true,IndependentCpuDesktop.KnownIssuesEnglish+"?x=1",open);
        IndependentCpuDesktop.OpenOfficialSite(true,false,IndependentCpuDesktop.KnownIssues,open);
        if(IndependentCpuDesktop.OfficialSiteIntent("asksolver-known-issues:zh-CN")!=IndependentCpuDesktop.KnownIssues ||
          IndependentCpuDesktop.OfficialSiteIntent("asksolver-known-issues:en")!=IndependentCpuDesktop.KnownIssuesEnglish ||
          IndependentCpuDesktop.OfficialSiteIntent("asksolver-known-issues:https://example.com")!=null) throw new Exception("Unexpected known issues intent.");
        if(launches!=4) throw new Exception("Expected exactly four external handoffs.");
        Console.WriteLine("PASS: official-site and known-issues dispatcher, exact popup allowlist, fixed locale intents and localized fallback; no actual launch");
        return 0;
    }
}
