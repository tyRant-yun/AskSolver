using System;
using System.Linq;
internal static class UpdateChangelogTest {
    private static void Check(bool ok,string name) {if(!ok) throw new Exception(name);}
    public static int Main() {
        Check(DesktopUpdates.StableRelease(false,false,"v0.3.6"),"stable feed eligible");
        Check(!DesktopUpdates.StableRelease(true,false,"v0.3.6"),"unpublished draft");
        Check(!DesktopUpdates.StableRelease(false,true,"v0.3.7"),"GitHub prerelease despite stable-looking tag");
        Check(!DesktopUpdates.StableRelease(false,false,"v0.3.7-rc.1"),"RC falsely marked stable");
        Check(!DesktopUpdates.StableRelease(false,false,"v0.3.7-preview.2"),"preview falsely marked stable");
        Check(!DesktopUpdates.StableRelease(false,null,"v0.3.7"),"channel metadata missing");
        var xs=DesktopUpdates.Summary("# v0.3.x\n## 中文\n### 新增\n- **范围预设。** 支持新的编辑方式。\n### 修复\n- 损坏的研究不会自动覆盖\n- <script>alert(1)</script>\n- [read](https://example.com)\n- 控制\u202E字符不可进入\n### 性能\n- "+new String('长',300)+"\n- 另一条有效说明\n- 第5项说明可以显示\n- 第6项不能放进列表\n## English\n- English must not duplicate Chinese.\n## Verification / 核验\n- Native build tests passed");
        Check(xs.Length==5,"five rows only");
        Check(xs[0]=="新增：范围预设。 支持新的编辑方式。","bold label and category");
        Check(xs[1]=="修复：损坏的研究不会自动覆盖","fix label");
        Check(xs[2].Length<=120 && xs[2].EndsWith("…"),"long line bounded");
        Check(!xs.Any(x=>x.Contains("script") || x.Contains("https") || x.Contains("English") || x.Contains("Native")), "links, code, duplicate translations, verification rejected");
        var legacy=DesktopUpdates.Summary("## 中文\n- **GPU Full 保存更可靠。** 保留原始策略。\n- **AI 研究助手。** 支持新问题。\n## English\n- Must not display");
        Check(legacy.Length==2 && legacy[0].StartsWith("GPU Full 保存更可靠。"),"legacy bullets");
        Check(DesktopUpdates.Summary("## Verification\n- Build SHA 12345").Length==0,"no notes");
        Check(DesktopUpdates.Summary(null).Length==0,"null");
        Console.WriteLine("PASS: stable channel filtering, release note parser, categories, caps, legacy, unsafe content and no-notes"); return 0;
    }
}