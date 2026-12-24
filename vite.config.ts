import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

function checkoutIdentity() {
  const git = (...args: string[]) =>
    execFileSync("git", args, { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    return {
      productCommit: git("rev-parse", "--verify", "HEAD"),
      uiTree: git("rev-parse", "--verify", "HEAD:src"),
      dirty: git("status", "--porcelain", "--untracked-files=normal").length > 0,
    };
  } catch {
    return { productCommit: null, uiTree: null, dirty: null };
  }
}
const clientBuildId = new Date().toISOString();
const productVersion: string = JSON.parse(readFileSync(new URL("./package.json",import.meta.url),"utf8")).version;

export default defineConfig({
  define: {
    "import.meta.env.VITE_CLIENT_BUILD_ID": JSON.stringify(clientBuildId),
  },
  plugins: [
    react(),
    {
      name: "client-build-metadata",
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "build.json",
          source: JSON.stringify({ id: clientBuildId, productVersion, ...checkoutIdentity() }),
        });
      },
    },
  ],
  // Native builds, persisted work and generated HTML are not frontend sources.
  // In particular Playwright reports must not trigger full-page reloads mid-answer.
  server: {
    proxy: { "/api/analysis": "http://127.0.0.1:5174" },
    watch: {
      ignored: [
        "**/.artifacts/**",
        "**/.data/**",
        "**/engines/**",
        "**/.venv-rules/**",
        "**/playwright-report/**",
        "**/test-results/**",
        "**/coverage/**",
        "**/dist/**",
      ],
    },
  },
  optimizeDeps: { entries: ["index.html"] },
  preview: { proxy: { "/api/analysis": "http://127.0.0.1:5174" } },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: { groups: [{ name: "vendor", test: /node_modules/ }] },
      },
    },
  },
  test: {
    include: ["tests/state/**/*.test.ts", "tests/runtime/**/*.test.ts"],
    environment: "node",
  },
});
