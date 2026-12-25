# Desktop startup: measure readiness, not merely launch

The standalone Windows launcher verifies the selected embedded/signed payload before starting its workbench. Its native progress window runs on a separate STA message loop and does not skip any verification or trust checks. Phases come from actual transitions: verifying, extracting when needed, probing an update, then starting the native child. There is no percentage estimate and no minimum display time. The inner workbench uses the same brand and phase labels while starting the local runtime, preparing or installing WebView2, and opening the editor.

For an update-enabled desktop, the cover is removed on the existing local workbench-ready message, not simply on starting the WebView. The existing timeout/exit/rollback contract remains unchanged. Non-update QA and legacy workbench builds remove the cover on successful navigation. The cover's timer stops when hidden. Known startup failures no longer leave an animation running underneath an error.

An incremental update that replaces the inner workbench cannot update the already-running old standalone launcher: users of the old launcher obtain the improved inner cover only. The native outer feedback becomes available in a newly downloaded full launcher.

## Evidence-based gate

For native startup changes, use a trusted staged release on Windows; avoid opening an installed user profile or triggering a real solve. The following runs an isolated update-enabled noncompact native probe (not the live compact mutex). It verifies editor-ready, writes relative phase timings, and renders the actual native startup control in both languages for review.

```powershell
./desktop/test-startup-cover.ps1 -BaseStage <existing-trusted-stage> -EvidenceDirectory <new-isolated-directory>
```

Review the screenshots and probe.json. The output directory includes a separate copied payload and profile. These are diagnostic files, not release assets. A native probe is necessary but not sufficient evidence for final distribution: repeat the real signed launcher→upgrade→cold restart acceptance gate for a release, independently verify its signatures, and use a clean Windows environment to test offline WebView2 installation. Browser installation is not part of the probe above.

The native workbench's local startup-phases.txt gives monotonic elapsed milliseconds and phase names, with the transient desktop PID (to bind readiness to one process), no session IDs, ports or user content. It does not measure standalone launcher verification or prove rendered input is usable. Combine it with a browser check that actually edits a field after the real native service has loaded. Do not infer speed gains from comparing the very first run of one build with a subsequent warm file-cache run of another.

## Package tradeoffs

The standard launcher is intentionally distinct from the full offline package. The latter includes the pinned WebView2 runtime installer and is useful for machines with no usable WebView2 or internet access. The standard package reuses the system browser runtime. Do not blindly distribute the offline bundle to all users or remove runtime/payload validation to reduce apparent load times.

A size audit should report compressed contributions in the actual release archive, not source-tree size. Prioritize dependencies that dominate the archive and establish real cold-start, correctness, maintenance and install-size evidence before changes to runtime architecture. Video/image and UI micro-optimizations alone cannot halve a package dominated by its Node and Python runtimes.
