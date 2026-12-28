# AskSolver interactive study

The Chinese and English homepages embed MiniStudy. The full study uses the desktop research components with a static adapter. The public HU 3-bet study covers selected flop and turn decisions on Q♠ 8♥ 4♦, with a 20 bb pot and 90 bb behind. Combo strategies, action EV, ranges and turn comparisons come from the exported study. A desktop prompt handles river play, unsupported lines, new solves, AI and Node Lock.

Run from the repository root after installing dependencies.

```sh
node --import tsx prototype/react-playground/verify-data.mts
node node_modules/vite/bin/vite.js build --config prototype/react-playground/vite.config.ts
node scripts/site/native-sandbox-assets.mjs
node scripts/site/build.mjs
node prototype/react-playground/render.mjs
```

Captures go to `.artifacts/react-playground-render` or `SITE_CAPTURE_DIR`. See [site delivery](../../docs/site-release.md) for deployment. Keep the original archive and service receipts outside the site.
