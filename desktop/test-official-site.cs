// Compile alongside IndependentCpuDesktop.cs with its pinned WebView2 references;
// /main:OfficialSiteTest exercises dispatch only and never launches the system browser.
using System;
internal static class OfficialSiteTest {
    public static int Main() {
        int launches=0;
        Action<string> open=url=>{
            if(url!="https://tyrant-yun.github.io/AskSolver/") throw new Exception("Unexpected destination.");
            launches++;
        };
        IndependentCpuDesktop.OpenOfficialSite(true,true,"https://tyrant-yun.github.io/AskSolver/",open);
        IndependentCpuDesktop.OpenOfficialSite(false,true,IndependentCpuDesktop.OfficialSite,open);
        IndependentCpuDesktop.OpenOfficialSite(true,false,IndependentCpuDesktop.OfficialSite,open);
        IndependentCpuDesktop.OpenOfficialSite(true,true,"https://tyrant-yun.github.io/",open);
        IndependentCpuDesktop.OpenOfficialSite(true,true,"http://127.0.0.1:63176/solver/real",open);
        if(launches!=1) throw new Exception("Expected exactly one external handoff.");
        Console.WriteLine("PASS: official-site dispatcher, 5 cases; no actual launch");
        return 0;
    }
}
