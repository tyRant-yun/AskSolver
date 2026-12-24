# User-visible field regressions

A green component check says nothing about a packaged WebView handing a link
to the default browser. Keep those observations separate. The release owner
accepts the *user journey on a specific build*, not a count of passing tests.

| Contract | Boundary / positive observation | What makes the gate red |
|---|---|---|
| LOC-SITE | Real WebView2: click brand in both languages. One OS handoff per click; current route and draft survive. Finite native route list, not arbitrary URLs. | Root-only route, duplicate launch, navigation away, unrecognized intent opening anything. |
| LOC-PERSIST | Real desktop or desktop QA host, same isolated profile, cold restart on different localhost ports and from a different install path; test override of the OS default and a conflicting legacy origin preference. | Same-port reload, English lost at restart, old storage wins, or incorrect clean-home default. |
| DRAFT-EMPTY | New study is really empty (board, pot, effective stack, two weighted ranges). Explicit template and restored nonempty study preserve their values. | Placeholder or implicit ranges treated as a valid new study; clearing an existing study. |
| LOC-SETUP / LOC-LIBRARY / LOC-ASSISTANT | Reach the declared screens in a **real product runtime**; record visible copy, accessible names, tooltips, dynamic/empty/error states. Existing study must still identify the same node, combo facts, actions and values after language switching. | Missing screen, wrong language, unexpected product-owned Chinese, data altered. Exempt only exact original user text, never an entire area. |
| GATE-DELIVERY | Clean exact candidate SHA, selected contract IDs, immutable artifacts from that run; final Win64 checks identify the actual standard EXE by SHA-256. | Different HEAD, missing result/ID, stale/altered artifact, real Windows case substituted with browser-only evidence. |

## Merge

1. From a clean candidate: `node scripts/field-acceptance.mjs plan BASE_SHA HEAD_SHA`. Use the PR base and head, both 40 hex characters. The same classifier is called within product delivery. Docs-only changes need none of these Windows tests.
2. Build the candidate UI and run the **affected** observed journeys. `desktop/test-official-site.ps1 -WebViewFiles <pinned runtime DLLs> -Click` compiles the checked-out native handler and tests real WebView2 clicks. Its callback records the URL without starting the OS browser. It writes `.artifacts/native-site/probe/site.record.json` and its log/screenshot. For language persistence run `desktop/test-ui-locale.ps1 -BaseStage <stage> -EvidenceDirectory <dir>`; use its raw `desktop-locale.json` (five actual cold starts). Do not use an earlier branch's screenshots as evidence of the integrated build.
3. Collect a private JSON receipt outside Git: `{ "version": 1, "head": "<exact sha>", "records": [...] }`. Each record contains `id, head, platform, artifacts`; each artifact has a file **relative to the receipt** and its SHA-256. Reference the original trace by `trace` for LOC-SITE/PERSIST. Use the observed fields in `scripts/field-acceptance.mjs` (the executable matrix). For browser coverage store per-screen results from `assertEnglishSurface`, the capture file, and the semantic assertions for that view. Never hand-fill observations that were not run. A trace or screenshot remains a review artifact, not proof of a different subsystem.
4. `node scripts/field-acceptance.mjs check BASE_SHA HEAD_SHA evidence.json`. Set `ASKSOLVER_FIELD_EVIDENCE` to that receipt for normal `product-delivery.mjs seal/deliver`. Changed or absent artifacts fail again when landing. The deterministic Node tests exercise deliberately wrong observations and are included in the existing CI contract groups. They do **not** substitute for the affected desktop checks.

## Stable release

After building (not before an EXE exists), run the standard EXE in a clean Windows profile. For the affected native routes, observe actual default-browser target URLs for both language clicks; for preference changes, fully quit and reopen the package on another port. In a network-disabled Sandbox, observing the default browser target proves handoff, not online page availability. Save the observation as a JSON artifact with `head, exeSha256, clickSource: "standard-exe", systemBrowserUrls, session: "standard-exe", fromOrigin, toOrigin, restartPreferencePreserved` as applicable. Bind it in receipt.release with the same head, exeSha256, and trace {file,sha256}. Verify the candidate package and the unedited log:

```
node scripts/field-acceptance.mjs release PREVIOUS_STABLE_SHA RELEASE_SHA evidence.json AskSolver.exe
```

This is a behavioral release check in addition to signed update verification. The ordinary merge helper does not publish releases. A source QA host is not a signed executable, a test callback is not a browser process and a healthy homepage is not proof that the product clicked the correct link. If the actual run is absent, record the release as blocked instead of filling the report. Do not rerun solver training for a UI-only change.
