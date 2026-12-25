// Independent prerequisite probe. No AskSolver code, network, or existing user profile.
using System;
using System.IO;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class ReleaseEnvironmentProbe : Form {
    private readonly string profile, log;
    private readonly WebView2 view = new WebView2();

    [STAThread]
    static int Main(string[] args) {
        if (args.Length != 2) return 3;
        try {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new ReleaseEnvironmentProbe(args[0], args[1]));
            return Environment.ExitCode;
        } catch (Exception e) {
            File.AppendAllText(args[1], "ERROR probe " + e.ToString() + Environment.NewLine);
            return 3;
        }
    }

    ReleaseEnvironmentProbe(string profile, string log) {
        this.profile = profile; this.log = log;
        ShowInTaskbar = false; Opacity = 0; Controls.Add(view);
        Environment.ExitCode = 3;
        Shown += async (sender, e) => {
            string step = "default-detection";
            try {
                string version = CoreWebView2Environment.GetAvailableBrowserVersionString();
                if (String.IsNullOrWhiteSpace(version)) throw new InvalidOperationException("Default runtime version absent");
                Write("DETECTED " + version);
                step = "default-create";
                var env = await CoreWebView2Environment.CreateAsync(null, profile, new CoreWebView2EnvironmentOptions());
                Write("CREATED " + env.BrowserVersionString);
                step = "default-control";
                await view.EnsureCoreWebView2Async(env);
                step = "offline-navigation";
                view.CoreWebView2.NavigationCompleted += (o, result) => {
                    if (result.IsSuccess) {
                        Write("NAVIGATED");
                        Environment.ExitCode = 0;
                    } else {
                        Write("ERROR offline-navigation " + result.WebErrorStatus);
                        Environment.ExitCode = 2;
                    }
                    Close();
                };
                view.CoreWebView2.NavigateToString("<!doctype html><html><body>WebView2 prerequisite</body></html>");
            } catch (Exception ex) {
                Write("ERROR " + step + " HRESULT=0x" + ex.HResult.ToString("X8") + " " + ex.ToString());
                // A broken independent probe/SDK loader is not a known runtime failure.
                Environment.ExitCode = (ex is DllNotFoundException || ex is BadImageFormatException ||
                    ex is EntryPointNotFoundException || ex is TypeLoadException ||
                    ex is MissingMethodException || ex is FileLoadException || ex is FileNotFoundException ||
                    ex is TypeInitializationException) ? 3 : 2;
                Close();
            }
        };
    }

    private void Write(string line) { File.AppendAllText(log, line + Environment.NewLine); }
}
