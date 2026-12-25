using System;
using System.Drawing;
using System.Globalization;
using System.Windows.Forms;

// Render the actual native cover at the shipped size and culture, not a mockup.
internal static class StartupCoverTest {
    [STAThread] static void Main(string[] args) {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        foreach(string language in new[]{"zh-CN","en-US"}) {
            System.Threading.Thread.CurrentThread.CurrentUICulture=CultureInfo.GetCultureInfo(language);
            using(var icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath))
            using(var cover=new StartupCover(icon){Size=new Size(520,290)}) {
                foreach(StartupPhase phase in Enum.GetValues(typeof(StartupPhase))) {
                    var message=StartupCover.Message(phase,StartupCover.Chinese);
                    if(String.IsNullOrEmpty(message) || message.IndexOf('%')>=0) throw new InvalidOperationException("Unexpected startup copy.");
                    cover.SetPhase(phase);
                    using(var bmp=new Bitmap(520,290)) {
                        cover.DrawToBitmap(bmp,new Rectangle(0,0,520,290));
                        bmp.Save(System.IO.Path.Combine(args[0],language+"-"+phase+".png"));
                    }
                }
            }
        }
    }
}
