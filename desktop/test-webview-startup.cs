using System;
internal static class WebViewStartupTest {
    static void Equal(string expected,string actual,string label) {
        if(expected!=actual) throw new Exception(label+": expected "+expected+" but got "+actual);
    }
    static WebViewDependencyState State(string version=null,string registered=null) {
        return new WebViewDependencyState {Version=version,RegisteredVersion=registered,SdkError=version==null?"WebView2RuntimeNotFoundException:0x80131500":null};
    }
    [STAThread] static void Main() {
        var missing=State();var damaged=State(null,"159.0.4402.55");var healthy=State("159.0.4402.78");
        Equal(null,WebViewStartupFailureCode.BeforeInstall(healthy,true),"working runtime skips installer");
        Equal(null,WebViewStartupFailureCode.BeforeInstall(healthy,false),"standard working runtime skips installation");
        Equal("runtime-missing",WebViewStartupFailureCode.BeforeInstall(missing,false),"standard missing");
        Equal("runtime-registered-unavailable",WebViewStartupFailureCode.BeforeInstall(damaged,false),"standard broken");
        Equal("install",WebViewStartupFailureCode.BeforeInstall(missing,true),"offline missing");
        Equal("install",WebViewStartupFailureCode.BeforeInstall(damaged,true),"offline registered broken");
        Equal("runtime-probe-failed",WebViewStartupFailureCode.BeforeInstall(new WebViewDependencyState{SdkError="DllNotFoundException:0x80131524"},true),"damaged SDK not mistaken for absent runtime");
        Equal("installer-newer-version-present",WebViewStartupFailureCode.AfterInstall(true,unchecked((int)0x8004090d),damaged),"real downgrade HRESULT");
        Equal("installer-setup-failed",WebViewStartupFailureCode.AfterInstall(true,unchecked((int)0x80040902),damaged),"real setup HRESULT");
        Equal("installer-access-denied",WebViewStartupFailureCode.AfterInstall(true,unchecked((int)0x80070005),missing),"denied HRESULT");
        Equal("installer-access-denied",WebViewStartupFailureCode.AfterInstall(true,5,missing),"denied Win32");
        Equal("installer-failed",WebViewStartupFailureCode.AfterInstall(true,17,missing),"generic nonzero");
        Equal("installer-completed-runtime-unavailable",WebViewStartupFailureCode.AfterInstall(true,0,damaged),"success code cannot override missing runtime");
        Equal("installer-timeout",WebViewStartupFailureCode.AfterInstall(false,null,healthy),"timeout even if runtime appears");
        Equal(null,WebViewStartupFailureCode.AfterInstall(true,0,healthy),"healthy SDK after install");
        Equal(null,WebViewStartupFailureCode.AfterInstall(true,unchecked((int)0x8004090d),healthy),"working newer runtime preserves compatibility");
        foreach(var id in new[]{"runtime-missing","runtime-registered-unavailable","installer-newer-version-present","installer-access-denied","installer-timeout","installer-completed-runtime-unavailable","installer-setup-failed","runtime-initialize-failed","runtime-probe-failed","installer-failed"})
            if(WebViewStartupReport.UserMessage(id,true)==WebViewStartupReport.UserMessage(id,false)) throw new Exception("missing bilingual message "+id);
        foreach(var code in new[]{"runtime-missing","runtime-registered-unavailable","installer-newer-version-present","installer-access-denied","installer-timeout","installer-completed-runtime-unavailable","installer-setup-failed","runtime-probe-failed","runtime-initialize-failed","installer-start-failed","installer-failed"}) {
            int exit=WebViewStartupReport.ChildExitCode(code,false);
            if(exit==0||exit==11) throw new Exception("regular dependency failure not distinguishable");
            Equal(code,WebViewStartupReport.Category(exit),"classification preserved across child exit");
            if(WebViewStartupReport.ChildExitCode(code,true)!=11) throw new Exception("probe exit contract changed");
        }
        if(WebViewStartupReport.ChildExitCode(null,false)!=11||WebViewStartupReport.Category(11)!=null||WebViewStartupReport.Category(0)!=null)
            throw new Exception("ordinary error or success misclassified");
        Equal(System.IO.Path.Combine(@"C:\example","startup-phases.txt"),WebViewStartupReport.DiagnosticsPath(@"C:\example\last-start.txt"),"actual trace sibling");
        var actual=WebViewDependencyState.Probe();
        Console.WriteLine("Observed actual Windows SDK: "+actual.Describe());
        Console.WriteLine("PASS 16 recovery decisions + bilingual guidance");
    }
}