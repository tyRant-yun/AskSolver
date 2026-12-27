# Native React fixed-study prototype

**Local experiment only.** Not the deployed website and not an online solver. The render entry is isolated from the desktop router and native host; it is not part of the desktop build. Source baseline Product `b0e2bc10a8b1217e6659a764d3bc6410003cb526` (official v0.5.0 site source). Data exactly the existing 0.5.0 candidate export under `site/samples`, product `7fd65a13ed007f0edb495cbcc1a48840652fcf9d`, Core `b193b65394d53584c357876bcde41afc24d7cbe3`. The sample is not re-solved and does not claim source equivalence to the exact public desktop package.

## Product design

Open the actual native research workbench with the most legible 77 case and leave plenty of room for the strategy matrix, action history and combo cards. Primary CTA remains Download desktop, with a clear fixed-solution badge and known scope. Use the same native action colors, EV, equity, probability, hand group, filtering, themes and locale implementations. On mobile, stack native components and scroll the action line horizontally inside the workbench (not the entire page). No fake chat panel.

## Boundaries

- `HuResearchWorkbench`, its `ResultMatrix`, `SpotLine`, `StrategyActions`, `HuComboCards`, `ComboSlotMatrix`, `HuStrategyGroups`, `RangeDistributionChart`, `HuPublicCardPicker` and product styles are shared. Optional `availableActions` prevents following a legal action whose child is not present in the exported set. A legal action's shown frequency/EV remains honest even when its child is disabled. No desktop behavior changes without this new optional prop. No `ProductShell`, `RealAnalysisPage`, CEF startup, update/notice, desktop jobs, filesystem or DB are mounted in the browser.
- Browser adapter: `readIndex` verifies the build-pinned SHA-256 and `readNode` verifies the per-node digest and exact path/seat/action shape. `rowsFor` normalizes compatible joint reach per seat, not naive average of combo frequencies. `actionsFor` uses the actual moves/all-in and `sizeContext` reconstructs the action commitment ledger. `availableKey` and `hasChild` make the 81 exported nodes (75 BB77 + 6 River Lock) the only browsable paths; 74 decision nodes, 7 chance nodes, 6 precomputed lock counterparts. On all 81 data files, 172 strategy aggregates independently reconcile against source. 129 action continuations have no node export and remain disabled. There are 49 actual selectable turn descendants on the small-bet/call branch; at the highlighted turn bet/call, only 2c has a river node. Chance UI reports the distinction between card summaries and exported nodes.
- Both seats, exact suits, weighted strategies, action EV, class/combos, ranges, filters and chart/group views are real supported data. Node lock is a read-only original/locked comparison of two prior solves; actual IP fold 45.433% to 53.529% under each solution's corresponding reach is not an arbitrary locked input value. No online solve, range editing, live AI, GPU, practice, files, account, API key, NodeLock re-solve, EV breakdown, full-card report, archive writes or fabricated terminal values. The report and EV attribution tabs are excluded explicitly by omitting their capabilities.
- Dedicated Vite entry, relative content-hashed CSS/JS, original immutable sample bytes; local static server only GET/HEAD on loopback. HTML CSP disables workers and cross-origin network. Shared `HuResearchWorkbench` still contains its existing desktop range comparison code behind the optional `solution` branch; this prototype never passes a `solution`, and all range data arrives through fixed adapter. Browser tests record zero API/external requests. If deploying, extract capability provider/interface from that branch to tree-shake unreachable local client code, and add a generated strict static asset manifest with deployment and old-cache proof.
- Use only source-backed relative paths; do not copy private study archives. HTML is an independent entry and must be linked as the secondary online experience from the website homepage, not replace the download CTA.

## Local verification

Run at repository root with pinned Node 24 and installed npm dependencies:

```
node node_modules/typescript/bin/tsc --project prototype/react-playground/tsconfig.json
node --import tsx prototype/react-playground/verify-data.mts
node node_modules/vite/bin/vite.js build --config prototype/react-playground/vite.config.ts
node prototype/react-playground/render.mjs
node prototype/react-playground/serve.mjs 43915
```

Open http://127.0.0.1:43915/ or append `?lang=en`. Output `.artifacts/react-playground-dist`, screenshots and receipts `.artifacts/react-playground-render`. First view loads 626.7 KB raw / ~205 KB gzip JS, 445.4 KB raw / ~63 KB gzip CSS, 44.54 KB index and 35.18 KB root. All fixed samples total 3.3 MB raw, fetched lazily one node at a time. No new solve or paid model; browser witness uses isolated headless Edge with actual desktop view and mobile sizes. The site-only temporary detail CSS workaround explicitly mirrors the currently developing 0.5.1 layout fix. Remove that narrow desktop and tablet compatibility rule once the independent shared layout fix is merged, then rerun visual tests before any promotion.

