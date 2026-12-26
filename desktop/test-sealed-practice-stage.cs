using System;
using System.IO;

// Guest-only acceptance transport. The real production stage verifies the test-signed
// ticket and payload, enforces rollback/serial policy and commits its own Pending state.
internal static class GuestStageSignedUpdate {
    public static int Main(string[] args) {
        if (Environment.UserName != "WDAGUtilityAccount" || args.Length != 0)
            throw new InvalidOperationException("Run only in the isolated Windows Sandbox.");
        string root=@"C:\Input";
        UpdateTicket target=UpdateTicket.Parse(File.ReadAllText(Path.Combine(root,"candidate.ticket")));
        string deltaTicket=Path.Combine(root,"candidate.delta.ticket");
        UpdateDelta delta=null;
        if(File.Exists(deltaTicket)) {
            Environment.SetEnvironmentVariable("RIVERLINE_EMBEDDED_SHA256",DesktopPayloadPin.Sha256);
            delta=UpdateDelta.Parse(File.ReadAllText(deltaTicket),target);
            if(delta.Source(UpdateStore.Load())!=UpdateStore.Embedded || !File.Exists(UpdateStore.Embedded))
                throw new InvalidDataException("The old standard launcher did not cache the expected base.");
        }
        UpdateStage.Apply(target,delta,(asset,output,limit)=>{
            if(asset!=(delta==null ? "AskSolver-policy-win-x64.zip" : "AskSolver-policy-win-x64.delta")) throw new InvalidDataException();
            using(var input=File.OpenRead(Path.Combine(root,delta==null ? "candidate.zip" : "candidate.delta"))) {
                if(input.Length!=limit) throw new InvalidDataException();
                input.CopyTo(output);
            }
        });
        return 0;
    }
}
