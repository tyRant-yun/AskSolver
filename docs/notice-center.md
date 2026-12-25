# Notice center (experimental integration)

The local workbench has a single bell for two **separate trust domains**:
- Product / compatibility / security notices are signed static content fetched only when the configured desktop is open. No user account, remote job data, push service or telemetry.
- Local notifications project terminal receipts from the real Solver job state and research job journal. They do not schedule work, publish a new result, or interpret a failed job as a solved archive. The direct resident GPU worker's transient training/export states are not a durable job journal, so this first slice does not fabricate completion notifications for those routes.

The bell never opens itself, steals focus, emits sound or blocks solve. Important notices change the visible badge; opening the panel is always user-triggered. Read is explicit and persists across restarts. The automatic-announcement preference is independent from the desktop **update** preference, and when off blocks even manual remote checks. Local tasks remain available. An old product build that lacks this protocol cannot see remote notices; the website's stable bilingual known-issues pages and existing offline rollback instructions remain the recovery channel.

## Trust and publication boundary

**Production key provisioning and live publication are deliberately not performed in this branch.** `runtime/notices.ts:productionNoticeKeys` begins empty: the bell shows local tasks and “remote announcements are not configured”, with zero remote requests. To enable production, review a dedicated RSA public key (>=3072 bits) in that pinned map, release the client, then deploy the signed feed to the official Pages path:

    https://tyrant-yun.github.io/AskSolver/notices/v1/feed.json

Do not pin a URL-supplied key, embed an installer signing private key, or reuse the update protocol. Key rotation requires an approved client release with both old and new public pins during transition. No dynamically fetched trust roots. Old clients lacking the new public key will reject new signatures; keep the public recovery page.

Feed source validation: `contracts/notices.ts` is strict. The envelope carries keyId, canonical compact JSON payload bytes and RSA-SHA256 signature, both base64. Signed bytes include the domain prefix `asksolver.notice/1\n<keyId>\n` before the UTF-8 payload. Use the authoring helper with a separately authorized signing environment; the private key arrives through stdin, never in the repository, manifest, web payload or normal CI logs. The command only produces a new local file; it does not upload anything.

    node --import tsx scripts/sign-notices.ts source.json new-feed.json key-id [previous-feed.json]

Initial feed generation must be 1; each later generation must be the preceding verified generation + 1. A changed notice needs increased revision. An active unexpired notice must be explicitly withdrawn (increase revision, change status) instead of disappearing. Retain withdrawn tombstones until their expiration. The public feed is a single atomic snapshot, not a chain of partially published objects.

Publication review:
1. Check scope (affected version interval, channels, platforms) and both translations. No API keys or private study data. No arbitrary URLs, Markdown/HTML, executable instructions or remotely configurable action.
2. Review exact signed generation, revision, lifetime and transport bytes in a fixture. The signed payload includes issuedAt and validUntil; maximum lifetime is fourteen days, publication team must refresh the feed before expiry even if there are no new notices.
3. Stage the envelope at `site/notices/v1/feed.json` and run `node --import tsx scripts/verify-notices.ts site/notices/v1/feed.json` before deployment. The ordinary static-site gate also verifies any feed present, but permits an expired, signed historical feed so the recovery website can still be updated during an incident. Deploy the single envelope file to the fixed official URL only after approval; verify HTTP response, signature, generation and user-visible text. Publishing a new feed never downloads an update.
4. If a notice is wrong, publish a higher signed generation with a higher revised or withdrawn item. Restoring an earlier file is not rollback; clients reject it. Preserve the stable known-issues guide independently.

## Local persistence and network behavior

Three runtime-data files deliberately separate failure domains, all atomically replaced:
- `notices.local.v2.json`: user preference, remote and local read markers, and a marker that a remote trust floor has existed.
- `notices.trust.v2.json`: previously verified raw payload, digest and accepted time, protected by a record checksum. It defines the high-water generation and revision/tombstone constraints, never active display.
- `notices.cache.v2.json`: signed envelope and conditional-fetch token. Reverify against current pins and the ledger identity before displaying it.

Commit the establishment marker and trust ledger before committing a display cache. A crash may suppress a notice; it may not roll back a trusted generation. Corrupt or missing cache, or retirement of its signer, does not disable local read/opt-out. When the ledger remains intact, recover only from a current pinned signature with the exact same accepted digest or a newer valid transition. No stale ETag for an invalid cache. If the ledger is malformed or missing although any local marker/cache indicates earlier trust, remote checks stay blocked, even after opt-in or restart; restore a verified intact ledger backup or ship an explicitly reviewed new trust epoch, never delete the ledger to recover. Local tasks and their preferences remain independent.

The legacy `notices.v1.json` is retained. A valid legacy signed cache can be migrated only when no separated state has been established; unverifiable legacy cache cannot prove any former floor, so remote stays blocked while its valid local prefs migrate. A bad local preference file defaults to remote opt-out and does not erase the remote ledger. As with other local-first storage, malicious erasure of **all** files defeats prior-state knowledge; a wrong clock also limits freshness. This is not a claim of full TUF semantics.

The HTTPS endpoint is fixed, redirects prohibited, no credentials or user/workspace context sent; body, feed size and schema are bounded. Same-origin local UI session authentication is required even to read cached/local notifications. Independent teaching sessions do not receive job notifications. Only a visible product polls the local snapshot, and the runtime coalesces remote checks at 5.5–6.5 h jitter intervals. A manual refresh is throttled; timeout/backoff and ETag avoid repeated requests. A 304 cannot renew signed freshness. Expired verified items appear as history and never produce unread alerts. Explicitly disabling aborts in-flight requests; a late result cannot become live.

The release updater retains its existing separate signature, version and rollback contract. Website links use fixed, locale-specific native intents; no feed text opens any link.

## Acceptance / scope

Run targeted deterministic tests:

    node --import tsx --test tests/solver/notices.test.ts
    npm run build
    node --import tsx tests/solver/notice-center-browser.mts <fresh-evidence-dir>

The browser harness serves the actual built ProductShell from isolated local runtime state and uses an ephemeral signed local HTTP fixture. The busy witness sets a synthetic busy marker and observes real keyboard focus, not a running solver. It exercises bilingual rendering, read/disable/reload behavior, unauthorized request rejection, and narrow panel bounds; no native WebView2 host, production endpoint/key, paid provider or GPU solve is exercised.

The native exact-URL dispatch test can be run with the pinned WebView2 SDK:

    ./desktop/test-official-site.ps1 -WebViewFiles <pinned-sdk>

Production private key / public feed deployment, packaged full upgrade/restart, and a genuine running CPU or GPU solve during notice arrival remain release-acceptance boundaries. No new package dependencies.
