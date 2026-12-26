using System;
using System.Diagnostics;
using System.Reflection;
using System.Threading;

// Compile with the production sources and /main:DesktopShutdownTest. Never opens a window.
internal static class DesktopShutdownTest {
    private static void Check(bool value,string reason) {
        if(!value) throw new Exception(reason);
    }

    private static int Child(string name,bool eof) {
        using(var lease=DesktopInstance.Acquire(name,null)) {
            if(lease==null) return 1;
            Console.WriteLine("ready");
            if(Console.ReadLine()!=(eof?null:"close") || Console.In.ReadToEnd()!="") return 2;
            Thread.Sleep(100); // Outstanding save after pipe closure.
            return 0;
        }
    }

    private static void Run(bool eof) {
        string name=@"Local\AskSolver-Test-"+Guid.NewGuid().ToString("N");
        var start=new ProcessStartInfo(Assembly.GetExecutingAssembly().Location,name+(eof?" eof":" command")) {
            UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true
        };
        using(var child=Process.Start(start)) {
            try {
                Check(child.StandardOutput.ReadLine()=="ready","Missing child lock");
                Check(DesktopInstance.Acquire(name,null)==null,"Probe bypassed lock");
                Check(DesktopInstance.Acquire(name,()=>false)==null,"Cancel bypassed lock");
                int attempts=0;
                using(var next=DesktopInstance.Acquire(name,()=>{
                    attempts++;
                    if(attempts==1) return true; // Retry while the owner is still open.
                    Check(attempts==2,"Lock retained after exit");
                    if(eof) child.StandardInput.Close();
                    RuntimeShutdown.Stop(child);
                    Check(child.HasExited && child.ExitCode==0,"Shutdown skipped child cleanup");
                    RuntimeShutdown.Stop(child);
                    return true;
                })) {
                    Check(next!=null && attempts==2,"Retry did not reopen");
                    Check(DesktopInstance.Acquire(name,null)==null,"Second writer admitted");
                }
                Console.WriteLine((eof?"EOF":"close")+" drained, retry acquired once");
            } finally {
                if(!child.HasExited) {
                    child.StandardInput.Close();
                    if(!child.WaitForExit(2000)) child.Kill();
                }
            }
        }
    }

    private static int Main(string[] args) {
        if(args.Length==2) return Child(args[0],args[1]=="eof");
        try {
            Run(false);
            Run(true);
            return 0;
        } catch(Exception error) {
            Console.Error.WriteLine(error.Message);
            return 1;
        }
    }
}
