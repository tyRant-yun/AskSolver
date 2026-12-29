# Archived WebView2 after-use upgrade gate

For DesktopV1, verify the signed package, upgrade and rollback under the [current procedure](windows-release-updates.md). Record [native CEF observations](field-acceptance.md).

<details>
<summary>Legacy launcher and Windows Sandbox checks</summary>

Run this on Windows when a change touches immutable install files, Python child processes, the bootstrap, staging or the upgrade channel. This is **not** a per-UI-change test. It does not run a solver job, contact GitHub, call a paid model, or modify a user's installation.

## Two different claims

1. **Metadata policy:** `desktop/test-stable-update-feed.ps1 -WebViewFiles <packaged-WebView2-SDK>` checks the native release policy. Stable requires an explicitly non-prerelease GitHub release and a plain `vX.Y.Z` tag. This does not test a network request. Stable/RC policy does not loosen signed ticket parsing or alter historical archive readers.
2. **Native after-use:** use an isolated signed candidate, a real older offline EXE, and a standard bootstrap built from the older code with a disposable public trust anchor. Do not map release credentials or real user profiles into the guest. The stage is production code; only the delivery of already-downloaded bytes is simulated. It never writes update state by hand.

Prepare a fixture directory containing:

- `candidate.zip` and `candidate.ticket` from the same candidate; for an incremental also `candidate.delta` and `candidate.delta.ticket` against the standard embedded ZIP.
- `sealed-test-launcher.exe`: older standard bootstrap that embeds exactly that old ZIP and trusts **only the disposable test anchor**. `old-pin.cs` defines its public `ReleasePin`; `embedded-pin.cs` contains its standard ZIP SHA. The **signing private key is not an input to the test**.
- `lifecycle.json`: `{"baseOfflineExe":"AskSolver-X.Y.Z-win-x64-offline.exe","baseCommit":"<40 hex>","targetCommit":"<40 hex>","targetSerial":15}`. `targetSerial` is the signed monotonic sequence, not a version parsed from the UI.
- Put the genuine offline baseline EXE under a separate release assets directory. The runner only copies that named EXE to the read-only guest baseline folder.

Run in PowerShell 7 with the Windows Sandbox optional feature enabled:

    ./desktop/test-sealed-practice.ps1 -FixtureDirectory <fixture> -ReleaseDirectory <assets> -EvidenceDirectory <new-empty-path>

The fixture's test signing anchor is never a production trust override. The renderer click uses a fresh guest Edge profile and the **actual product HTTP server** started by its WebView2 desktop host. It is not a physical click on that host window. No fake response, development server or substituted study reader is used.

### What constitutes PASS

- Launch old EXE and create an identifiable user study before applying the update. Read a named existing solved reference and remember its solution ID.
- In delta mode require the old standard bootstrap to create the old embedded cache; real delta staging must verify and reconstruct the candidate without silently falling back to a full ZIP. Preserve/update-checksums are checked by the real native code.
- Confirm the exact candidate Git commit, signed serial and active ticket; after clearing previous-launch diagnostics wait for the candidate process PID, navigation, and editor-ready phase (emitted only after the startup cover is retired). A published baseline that predates readiness logging remains compatible. A navigation-only candidate never passes. Capture the foreground native workbench before the external-browser Practice driver; then play a hand, click a legal action and check settlement on the same hand. Verify inventory before and after exit, including missing, modified and extra files.
- Two **separate, normal** cold reopens of the old bootstrap must load that same candidate, with the same sealed file tree, user study draft/ID and solved reference ID, and no pending or recovered state. It is not enough to boot once.
- `host-files.json` contains file digests; `results/accept.log`, `status.txt` and the two Practice PNGs are the evidence. A missing status, timeout or absent final evidence is not a pass.
- Shutdown the successful test Sandbox when done. Signing or deploying a public release requires a separately authorized production pipeline; neither the fixture release tag nor fixture version is a public release.


### Guest foreground activation

The actual editor-ready window must remain the foreground window for the
native screenshot. Windows can deny programmatic foreground activation even
if the native editor is already visible
([SetForegroundWindow](https://learn.microsoft.com/windows/win32/api/winuser/nf-winuser-setforegroundwindow)).
In the isolated formal guest only, if the existing activation attempts do not
focus the verified workbench, the runner may issue one native pointer click
on its safe caption. It must first match the current process/window and
screen-visible bounds, validate the hit window and its root/PID, and require
the native non-client hit test to classify the location as the caption.
If no such point exists or input cannot establish the exact foreground
window, the run fails. It does not click client controls, force a topmost
window, waive the foreground check, or interact with the host user's desktop.

Before launching a new guest, run `desktop/test-sealed-focus-fallback.ps1`
from Windows PowerShell to compile the actual guest helper and check the
bounded caption geometry and native input ABI without sending host input.
The real signed lifecycle remains the behavioral gate.

Run `desktop/test-sealed-receipt-serialization.ps1` in Windows PowerShell
before packaging. The guest takes startup trace lines through
`[IO.File]::ReadAllLines` and reads state/fixture JSON as plain text:
Windows PowerShell 5.1 can attach file-provider metadata to
`Get-Content` results. Deep JSON serialization of those wrappers can
stall even after all native lifecycle operations have finished. The
regression roundtrips three phases and six 568-file inventories, preserving
trace strings and all receipt fields. It does not waive the actual
`observations.json`, `status.txt`, or verifier requirements.


### Block regression earlier

The compact packer now rejects runtime-generated `__pycache__`, `.pyc` or `.pyo` files **before** creating anchors and again on the file list used to write the archive. It does not remove evidence or silently filter files. Leaking write paths should be corrected rather than relaxing bootstrap verification.

The formal artifacts also bind native-practice.png, native-restart-1.png, and native-restart-2.png. Each shows a visible foreground native workbench, with matching PID, fresh ordered readiness trace, dimensions and SHA, independently of the Edge images. A missed readiness phase, fallback, navigation failure, nonforeground native window or early exit must fail the formal gate. The watchdog and product recovery policy are unchanged.

</details>
