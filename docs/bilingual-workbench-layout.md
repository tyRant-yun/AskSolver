# Bilingual workbench layout

Accessible names are public to users and screen readers, not layout identifiers. Keep them translated and meaningful; select structure with a class, `data-surface` or `data-matrix-role`. The same role is owned by the component rendering the element. Avoid tagging translated data and user-authored names. Using a dictionary test alone will not detect a collapsing grid.

## Change-based acceptance

* For CSS, matrix components or their labels, run `node --test tests/solver/locale-layout.test.mjs`, then the real-reader gate below. Text-only changes unrelated to geometry do not warrant a new GPU solve.
* For Compact service response changes, also run `node --import tsx --test tests/solver/compact-reply.test.ts`. An HTTP 200 with a business error is **not** an active job. Idle need not have an ID; active jobs need an identity.
* On a real compact production UI build, using the matching existing Windows launcher configuration and shipped starter directory, run:

  ```text
  node --import tsx scripts/check-bilingual-workbench.mjs <independent-launch-config.json> <starter-dir> <evidence-dir>
  ```

  First build with `VITE_COMPACT_TRIAL=1` and `npm run build`. Keep the signed native executables and packaged starter in their existing locations; the gate works in a private temporary workspace, opens a random local port and reads the saved strategy without training. The test does not impersonate the native launcher, installer or an AI provider.
* Inspect the emitted screenshots from English and Chinese at 1920×1032 and 1366×768. The gate checks 169 cells with 13 rows and matching layout/values, including mixed frequencies, a usable setup button, genuine range editing and language switching without losing the open node. Deliberately changing a selected hand or opening a different node is not a passing comparison. Inspect additional touched tabs rather than assuming this representative node covers all game states.

For full-tree research files that have all five view tabs and a comparison panel, also run the wide-archive gate. A small starter cannot expose the same toolbar width. Copy an existing archived study, catalog, native payload and launch configuration into a disposable workspace; the payload must include the candidate UI and a matching pinned runtime. Then run:

```text
node scripts/check-wide-workbench-layout.mjs <isolated-launch.json> <study-archive-id> <trusted-isolated-payload> <evidence-dir>
```

This checks actual text-box intersections, visible toolbar controls and strategy parity while switching languages, and actually toggles Weight. The archive is read, not recalculated.
