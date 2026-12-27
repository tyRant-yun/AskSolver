# User-visible field regressions

A green component check says nothing about a packaged desktop handing a link
to the default browser. Keep those observations separate. The release owner
accepts the *user journey on a specific build*, not a count of passing tests.

| Contract | Boundary / positive observation | What makes the gate red |
|---|---|---|
| LOC-SITE | Click the brand in both languages in the actual host. One OS handoff per confirmed click; current route and draft survive. Finite native route list, not arbitrary URLs. | Root-only route, duplicate launch, navigation away, unrecognized intent opening anything. |
| LOC-PERSIST | Use the same isolated profile across cold restarts on different ports and entry paths. Check clean defaults and preference precedence. Legacy QA also checks conflicting origin storage. | Same-port reload, English lost at restart, old storage wins, or incorrect clean-home default. |
| DRAFT-EMPTY | New study is really empty (board, pot, effective stack, two weighted ranges). Explicit template and restored nonempty study preserve their values. | Placeholder or implicit ranges treated as a valid new study; clearing an existing study. |
| LOC-SETUP / LOC-LIBRARY / LOC-ASSISTANT | Reach the declared screens in a **real product runtime**; record visible copy, accessible names, tooltips, dynamic/empty/error states. Existing study must still identify the same node, combo facts, actions and values after language switching. | Missing screen, wrong language, unexpected product-owned Chinese, data altered. Exempt only exact original user text, never an entire area. |
| GATE-DELIVERY | Clean exact candidate SHA, selected contract IDs, immutable artifacts from that run; final Win64 checks identify the actual standard EXE by SHA-256. | Different HEAD, missing result/ID, stale/altered artifact, real Windows case substituted with browser-only evidence. |

## Merge

Use the affected user journey when testing a change. A PR does not require a field receipt by default. To check a private observation bundle, run `node scripts/field-acceptance.mjs check BASE_SHA HEAD_SHA evidence.json` or supply `ASKSOLVER_FIELD_EVIDENCE` when sealing the PR. Keep each record bound to its actual candidate, trace and artifact digests. Never synthesize observations. Stable release verification below remains separate.

## DesktopV1 field records

The verifier reads the candidate Git objects to select the host. An old C# file
can still be present in a DesktopV1 build. Through v0.3.x keep the original
`windows-webview2` and `windows-desktop` logs. DesktopV1 requires
`windows-nativecef` for each affected native contract. A missing Git object,
mixed build or unknown host blocks verification.

For DesktopV1 each native record points to a JSON index with
`schema: "asksolver.cef-field/1"` and an ordered `runs` array of filenames.
Bind the index, each observation and the negative-case log separately in
`artifacts`. Record real Windows observations. Never copy synthetic values from
the verifier tests. Keep paths, command lines, credentials and user data out of
the receipt. Keep the underlying local UI and process captures for review.

* Start a clean standard build with isolated test data. In each run store the
  live gateway `/build.json` as `build`, ticket `zipSha256`, standard installer
  `exeSha256`, actual `entryPathSha256`, `dataPathSha256`, UTC `startedAt`,
  loopback `origin` and the unauthenticated POST `/_host/updates` status
  `noAuthStatus`. Require 403. Capture `processes` with pid, ppid, name and
  sha256 for the launcher, installed host, Node, visible CEF window and its
  renderer (type from the process flags). The window needs the owning numeric
  `hwnd`, `visible` and loaded `modules` keyed by DLL name with file digests.
  Scan the product tree for `webView2` names and `debugPorts`. Both arrays
  must be empty. Quit normally and record `exitCode` and `remainingPids`.
* **LOC-PERSIST** requires five real runs. Start the installer on a fresh
  profile, switch language, quit. Start the installed DesktopV1/AskSolver.exe,
  verify restored language and switch back. Start the same installer again,
  verify restoration without touching the selector. Use one data home, one
  installed payload and three distinct ports. The two paths identify the
  entry binaries. Two additional fresh homes must show actual Chinese and
  English system defaults. On each run record the packaged Node runtime's
  resolved `intl` locale and `before` / `after` observations with `selected`
  (visible selector text), `study` (visible navigation label) and `disk`
  (the parsed ui-locale.v1.json, null only when absent). A missing language
  environment is an unverified case. Overriding the UI language cannot prove
  clean-home defaults.
* **LOC-SITE** requires one installer run. In a nonempty synthetic draft,
  activate the official brand in Chinese then English. Verify the two native
  prompts, default No and cancel each. Capture two `clicks` with `brand`,
  `trusted`, actual dialog `target`, `defaultButton`, `choice` (both `no`),
  observed `systemBrowserUrls` and `before` / `after` with `route` and
  `draftSha256`. Keep the route /solver/real and draft unchanged. The index
  also references `denied`, a negative probe using the same loaded native and
  CEF DLLs. Record `modules` and `attempts` with target, gesture, dialogs and
  systemBrowserUrls. The root URL without a gesture and the root URL with
  `?x` and a gesture must yield neither a prompt nor an OS handoff.

At release, the package observation below must also include a DesktopV1
`siteRun` with the same installation identity and the two confirmed choices
(`yes`), each with one observed matching OS target. The release restart
origins must match the first two persistence runs. A cancelled prompt proves
only cancellation. An intercepted link cannot stand in for OS observation.

## Stable release

After building (not before an EXE exists), run the standard EXE in a clean Windows profile. For the affected native routes, observe actual default-browser target URLs for both language clicks; for preference changes, fully quit and reopen the package on another port. In a network-disabled Sandbox, observing the default browser target proves handoff, not online page availability. Save the observation as a JSON artifact with `head, exeSha256, clickSource: "standard-exe", systemBrowserUrls, session: "standard-exe", fromOrigin, toOrigin, restartPreferencePreserved` as applicable. Bind it in receipt.release with the same head, exeSha256, and trace {file,sha256}. Verify the candidate package and the unedited log:

```
node scripts/field-acceptance.mjs release PREVIOUS_STABLE_SHA RELEASE_SHA evidence.json AskSolver.exe
```

This is a behavioral release check in addition to signed update verification. The ordinary merge helper does not publish releases. A source QA host is not a signed executable, a test callback is not a browser process and a healthy homepage is not proof that the product clicked the correct link. If the actual run is absent, record the release as blocked instead of filling the report. Do not rerun solver training for a UI-only change.
