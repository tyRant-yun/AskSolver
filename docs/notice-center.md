# Notice center

The local workbench has a single bell for two **separate trust domains**:
- Product / compatibility / security notices are signed static content fetched only when the configured desktop is open. No user account, remote job data, push service or telemetry.
- 本机通知只投影业务终态。原求解与研究日志保留各自身份。统一策略 CPU/GPU 取 desktop-compute-jobs 的已保存、保留冻源、失败、中断与取消，不依靠调度成功判断落盘或收敛。Go 任务中心的校验、更新、锁定及读取失败共用原有收据与已读操作，下载更新成功只代表包已校验。

The bell never opens itself, steals focus, emits sound or blocks solve. Important notices change the visible badge; opening the panel is always user-triggered. Read is explicit and persists across restarts. The automatic-announcement preference is independent from the desktop **update** preference, and when off blocks even manual remote checks. Local tasks remain available. An old product build that lacks this protocol cannot see remote notices; the website's stable bilingual known-issues pages and existing offline rollback instructions remain the recovery channel.

## 有条件的公开提示

所有人都可以读取公开内容。版本范围、操作系统和已安装版本通道仍由已签名字段决定。新版还可按当前语言、已连接桌面提供的显示适配器厂商及有记录的近期引擎，在本机过滤显示和角标。未知设备不命中指定厂商。GPU 品牌无法证明 CUDA、显存、驱动健康或当前进程使用该设备。

现有客户端严格校验通知对象，添加属性将使整份信息无法使用。使用 [noticeIdFor](../contracts/notice-audience.ts) 生成可选的固定签名 ID，示例 `aud1-nvidia-gpu-zh-issue-driver`。字段依次为 aud1、显示厂商 nvidia/amd/intel、近期引擎 cpu/gpu/policy/lock、语言 zh/en、主题 notice/issue/release/recall、普通小写标识。前三项条件可用 any。总长仍不超过 64。旧客户端将它当作普通公开通知，请同时在中英文正文写明适用人群。条件改变需撤回旧 ID 并选择新 ID。普通 ID 沿用原语义。

recall 为重要版本撤回，必须使用 important，配合受影响版本范围与明确恢复建议。它仅提示用户去已有更新面板，不执行下载、回退或撤销本地授权。withdrawn 单独表示公告本身已经撤下。普通已读项默认收起，重要公告在标记已读后仍可见，撤回即从活动列表移除。公开请求不携带本地语言、厂商或作业信息。

## Trust and publication boundary

Production starts disabled until an independently reviewed dedicated public RSA pin and genuine empty generation-1 deployment exist. The runtime enables remote retrieval **only** after the verified genesis digest is committed in the active policy; v0.3.7 remains disabled. Signed v0.3.8+ refuses packaging with Notice Center disabled. Follow [the production handoff](notice-production-handoff.md) and actual signed publication proof. Official endpoint:

    https://tyrant-yun.github.io/AskSolver/notices/v1/feed.json

Do not pin a URL-supplied key, embed an installer signing private key, or reuse the update protocol. Key rotation requires an approved client release with both old and new public pins during transition. No dynamically fetched trust roots. Old clients lacking the new public key will reject new signatures; keep the public recovery page.

Feed source validation: `contracts/notices.ts` is strict. The envelope carries keyId, canonical compact JSON payload bytes and RSA-SHA256 signature, both base64. Signed bytes include the domain prefix `asksolver.notice/1\n<keyId>\n` before the UTF-8 payload. Use the authoring helper with a separately authorized signing environment; the private key arrives through stdin, never in the repository, manifest, web payload or normal CI logs. The command only produces a new local file; it does not upload anything.

    node --import tsx scripts/sign-notices.ts --fixture source.json new-feed.json key-id [previous-feed.json]

The local signing simulation requires initial generation 1; each later generation must be the preceding verified generation + 1. A manually provided prior file is NOT evidence of the actual deployed predecessor, so fixtures cannot be deployed through the production site gate. Production review binds generation, digest and lifetime ID history to the real last deployed trusted object, deny a non-first generation reset, and cover publication out-of-band checks. A changed notice needs increased revision. An active unexpired notice must be explicitly withdrawn (increase revision, change status) instead of disappearing. Retain withdrawn tombstones until their expiration. Never reuse an ID. Clients retain a bounded cumulative ID ledger (4000 IDs, reject on saturation instead of pruning), so a previously seen ID that disappears cannot later reappear even with a new revision. Clients that missed all intermediate generations cannot infer IDs they never saw; that is why the actual deployed lifetime history is a required publication invariant, not a client substitute. The public feed is a single atomic snapshot, not a chain of partially published objects.

Publication review:
1. Check scope (affected version interval, channels, platforms) and both translations. No API keys or private study data. No arbitrary URLs, Markdown/HTML, executable instructions or remotely configurable action.
2. Review exact signed generation, revision, lifetime and transport bytes in a fixture. The signed payload includes issuedAt and validUntil; default lifetime is 180 days (maximum 365 days); refresh before expiry even if there are no new notices. Each notice retains its independent expiration and withdrawal rules. A longer feed increases the maximum freeze/replay window for a disconnected or first-time client; it does not make stale notices override their individual expiration. **Rollout:** before publishing a feed longer than 14 days, distribute and verify the updated client through the existing signed updater with the old compatible feed. Until then use `scripts/prepare-notice.ts refresh draft.json --validity-days=7` (or any valid duration up to 14 days); do not publish the long feed first. Older clients reject a longer feed. Preserve pinned keys, exact generation, signed history, and existing site-release checks.
3. Stage the signed envelope at `site/notices/v1/feed.json`; run explicit `node scripts/check-release-site.mjs --deploy --publish-notice`. Commit the exact gh-pages candidate above the currently observed official tip. The guarded `scripts/notice-pages.ts` requires one parent equal to that tip, validates its actual feed bytes, and uses no force. Ordinary website deploys omit the publish flag: exact deployed bytes must remain unchanged, even if expired; stale source snapshots must be synchronized from the independently verified official feed first. After explicitly authorized publication, wait for Pages and run `node --import tsx scripts/verify-notices.ts --readback`. Publishing a feed never downloads an update.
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

    node --import tsx --test tests/solver/notices.test.ts tests/solver/notice-publication.test.ts tests/solver/notice-http.test.ts
    npm run build
    node --import tsx tests/solver/notice-center-browser.mts <fresh-evidence-dir>

The HTTP test exercises the actual authenticated service route, durable read and withdrawal after cold runtime restart; it is not a renderer proof. The browser harness serves the actual built ProductShell from isolated local runtime state and uses an ephemeral signed local HTTP fixture. The busy witness sets a synthetic busy marker and observes real keyboard focus, not a running solver. It exercises bilingual rendering, read/disable/reload behavior, unauthorized request rejection, and narrow panel bounds; no native WebView2 host, production endpoint/key, paid provider or GPU solve is exercised.

当前 Windows 产品使用自有 EXE 和嵌入式 CEF。官网入口由 [CEF 窗口](../desktop/go/host/native/window.cc) 和[固定链接清单](../desktop/go/host/native/actions.h)处理，测试不要触发真实外发。实窗复验应分开检查首条未读、手动已读、重开、撤回，以及关闭远端后本机计算、保留源与更新包通知。合成环境先关闭自动联网，使用隔离测试身份。官方私钥、网站读取和实际部署依赖独立授权。
