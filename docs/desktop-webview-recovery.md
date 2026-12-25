# Desktop WebView2 startup and recovery

## Contract and rationale

AskSolver uses Microsoft's installed Evergreen runtime. The x64 SDK's
`CoreWebView2Environment.GetAvailableBrowserVersionString()` is the authority
for dependency availability. EdgeUpdate's `pv` registration is a diagnostic hint
only: a registration or a file on disk is not evidence that the SDK can load it.
The application clears inherited `WEBVIEW2_*` settings before probing and
retains that policy. No arbitrary fixed-runtime path, registry mutation, ACL
change, downgrade or privilege elevation is performed by the product.

The v0.3.8 acceptance VM provided three distinct failure observations:
* WebView2 registration 159.0.4402.55, runtime executable directory
  159.0.4402.78, but the official SDK reported RuntimeNotFound
  (managed HRESULT 0x80131500). A matching file alone could not establish readiness.
* The older 158.0.4370.61 Evergreen installer returned 0x8004090D
  ("Higher version exists" / downgrade denied by EdgeUpdate).
* A current 159.0.4402.78 installer returned 0x80040902 after installed setup
  code 11. The native logs indicated the installer could not create an
  installation temporary directory. 0x80040902 is not a unique permission code;
  do not claim that it always means access denied.

Previously the app discarded actual installer exit codes and reduced all
offline failures to one generic error. The standard EXE treated a registered
but unusable runtime the same as a missing installation, and the initial
dialog did not explain how to recover a damaged registration.

## Recovery behavior

- Healthy SDK: use the installed version and skip the installer, even on an
  offline package. No workbench readiness is asserted until actual WebView
  initialization and the existing editor handshake.
- Missing registration and unavailable SDK: standard package asks the user
  to install Microsoft's Evergreen x64 or use the offline package.
- Existing registration but unavailable SDK: repair/update the existing runtime;
  do not remove a newer version. Unknown SDK-component errors instead ask the
  user to reinstall the application, rather than automatically installing WebView.
- Bundled offline setup runs at most once, uses the existing 150-second timeout
  and records exit as eight-digit hexadecimal. Setup returning zero alone
  never establishes availability. A usable runtime discovered after completed
  installation suffices, even when setup declined to downgrade. A timed-out
  installer is not force-killed or treated as success.
- Setup access denial, downgrade refusal, generic setup failure, nonzero exit,
  unusable-after-success and WebView initialization errors have separate
  bilingual recovery messages. Generic setup failures request checking disk,
  installation permissions and Microsoft's installer logs.
- The local `startup-phases.txt` contains before/after SDK lookup category,
  version, registered version, SDK exception type/HRESULT, installer exit or
  timeout and initialization failure where applicable. The localized dialog
  names the error category and diagnostic path; no diagnostic is sent online.
  The update child never blocks on modal input: a probe keeps exit 11, a
  pre-ready classified ordinary startup failure returns 21–31, and generic
  startup failure remains 11. The existing bootstrap waits for a nonzero
  child exit before reverting an active version. Consequently the updated
  launcher displays the classified dialog once, after the terminal embedded
  attempt exits, not on an intermediate failed activation. An older launcher
  does not understand the new category codes but already treats every nonzero
  exit as failure and preserves its normal fallback behavior. Its terminal
  UX is unchanged until the user uses the new launcher.
  The child initializes and writes the diagnostic via its actual last-start
  file sibling; the terminal launcher obtains the same path from the
  verified versions root parent and shows it only if the file exists.

## Verification

See [the Windows release gates](windows-release-updates.md#先检测升级验收机不先跑大构建)
for the separate existing-Runtime upgrade and zero-Runtime first-install
journeys. Standalone SDK probe results are never a product or signed lifecycle
PASS. Historical v0.3.8 release exception did not authorize any future waiver.


Run `desktop/test-webview-startup.ps1 -WebViewFiles <pinned SDK directory>
-EvidenceDirectory <fresh directory>` for the 16 executable policy cases and
an actual SDK-version observation. The test also verifies every classified
child exit maps to the intended terminal category, probe exit 11 and generic
errors are not misclassified. Run `desktop/test-update-delta.ps1 -WebViewRecoveryOnly`
for lightweight disposable update fixtures: failed probe, active child failure
with embedded fallback success (no report), and terminal failure (one report
after child exit). Then run the existing
`desktop/test-startup-cover.ps1 -BaseStage <trusted stage> -EvidenceDirectory
<fresh directory>` for true native editor-ready startup with the candidate
desktop source in an isolated test profile. The policy cases are not a
substitute for a real installer failure, missing-runtime machine or activated
standard EXE. Do not alter the user's WebView2 installation to create them.

A Fixed Version distribution is a potential *separately designed* product
feature, not a workaround for acceptance. The product would have to ship or
obtain the official Microsoft-signed distribution, bind its complete files to a
versioned authenticated manifest, maintain security servicing and use the same
verified explicit directory for both SDK availability and environment creation.
The release size, update strategy and trust boundary require separate review.
An environment variable alone cannot substitute for the default SDK
availability call in the tested environment; this release intentionally does
not enable such a bypass.
