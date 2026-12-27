# Publish the website against a verified desktop release

The static website and Windows release are separate operations. Until a newer stable release is publicly downloadable, keep the current `distribution.json`, its direct installer links and its signed notice intact. The fixed Playground and film have their own version and inputs.

From a clean product checkout, `node scripts/site/prepare-desktop.mjs RECEIPTS --serial=N` only plans the transition. Supply the independently allocated **production** sequence, never infer it from the assets. See [the release proof inventory](../../docs/site-release.md) for latest.json, tag-commit.json, verified.json, attachments.json, publisher.json, notice.json, the matching tagged INSTALL-AGENT.md and the independently downloaded public/ directory. The six-piece original assembly receipt may be reused for the base five assets and their digest list.

When a real patch has already passed the offline packer's full reconstruction and production-signature verification, include all three additional public assets in public/ and these independent receipts in RECEIPTS/:

* previous.json: official GitHub release metadata for the currently published base; its full ZIP SHA must equal the verified patch base.
* delta-verified.json: exact output of desktop/desktop-release.mjs verify-delta, not the creation or planning output.
* desktop-public.pem: the same independently trusted **public** release key as was used to verify both complete distributions; never supply private material.

The general SHA256.txt covers five full-distribution files only. SHA256.delta.txt has exactly two lines binding the base-specific .delta and its own .delta.ticket. The patch verifier checks the fixed channel, base ZIP hash, exact signed target full-ticket SHA-256 (not the target ZIP SHA-256), that ticket’s separate ZIP hash/size, patch size/hash, expanded bytes, both RSA tickets and recomputed public bytes. The whole-archive reconstruction remains the offline verifier's responsibility; a website test is not a Windows update rehearsal. For an isolated local check of the downloaded set use `node desktop/go/candidate/check-set.mjs RECEIPTS/public RECEIPTS` with patch assets, or omit the last argument for a six-file set. No public key or receipt directory is deployed to Pages.

Review the dry-run, then add `--write` to update this checkout, regenerating both locales without overwriting research/film provenance in the new READMEs. The previous public release remains the base until this transition is accepted. Normal publishing also requires anonymous readback, verified signed notices, and the independent main/gh-pages tree comparison. The preparer does not sign, push or publish. The homepage's case version follows the independently exported study catalog, not the current installer, and never claims the film was re-shot.

For changes to site interaction run the existing site/data checks plus `node --test tests/site/playground-browser.test.mjs` with Playwright Chromium installed (optionally specify TEST_CHROMIUM). The test opens only a loopback server and headless browser. Optional SITE_CAPTURE_DIR is a non-public screenshot folder.

Browser cache contract: every generated HTML route references content-addressed CSS/JS filenames. Module imports are bound to the referenced module’s digest before hashing their own bytes. The generator retains one previous manifest group so cached HTML continues to find its prior assets; legacy unversioned files are compatibility aliases, not used by new pages. Rebuild and run the browser-assets and playground-browser tests for any browser asset change. Do not rely on a hard refresh as a deployment fix.
