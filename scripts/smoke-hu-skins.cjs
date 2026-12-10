const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { fork } = require("node:child_process");
const { chromium, expect } = require("@playwright/test");

const root = path.resolve(__dirname, "..");
const out = path.join(root, ".artifacts", "hu-skins");
fs.mkdirSync(out, { recursive: true });
const data = fs.mkdtempSync(path.join(out, "runtime-"));
const child = fork(path.join(root, "runtime", "server.ts"), ["--serve"], {
  cwd: root,
  execArgv: ["--import", "tsx"],
  env: {
    ...process.env,
    RIVERLINE_PORT: "0",
    RIVERLINE_DATA: data,
    RIVERLINE_LOCAL_HU_DATA: path.join(data, "no-private-ranges"),
    RIVERLINE_SOLVER_THREADS: "1",
  },
  stdio: ["ignore", "ignore", "inherit", "ipc"],
  windowsHide: true,
});

const ready = new Promise((ok, fail) => {
  const timer = setTimeout(() => fail(Error("runtime startup timeout")), 15000);
  child.on("message", (msg) => {
    if (msg?.ready) {
      clearTimeout(timer);
      ok("http://127.0.0.1:" + msg.port);
    }
  });
  child.once("exit", (n) => {
    clearTimeout(timer);
    fail(Error("runtime exited: " + n));
  });
});

async function solveTinyFlop(url) {
  async function call(tool, input) {
    for (let i = 0; i < 8; i++) {
      const { token, revision, workspaceId } = await (
        await fetch(url + "/api/analysis/session")
      ).json();
      const result = await (
        await fetch(url + "/api/analysis/call", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Riverline-Session": token,
          },
          body: JSON.stringify({
            tool,
            input: {
              workspaceId,
              expectedRevision: revision,
              requestId: crypto.randomUUID(),
              ...input,
            },
          }),
        })
      ).json();
      if (result.code === "REVISION_CONFLICT") continue;
      assert.ok(result.ok, JSON.stringify(result));
      return result.data;
    }
    throw Error("workspace revision contention");
  }
  const check = { bet: "", raise: "" };
  const c = await call("real_case_create", {
    name: "三皮肤同解验收 · 本机原生",
    board: ["Qh", "Qs", "Js"],
    pot: 200,
    stack: 1000,
    betPercent: "50",
    ranges: [
      { AcAd: 10000, AsAh: 5000, "7c7d": 7000, TcTd: 6000, AcKc: 10000 },
      { KcKd: 10000, JcJd: 7000, Th9h: 10000 },
    ],
    turn: {
      kind: "hu-general-postflop/8",
      streetMenus: {
        flop: [{ bet: "50%", raise: "" }, check],
        turn: [check, check],
        river: [check, check],
      },
    },
  });
  const spec = await call("real_spec_create", {
    caseId: c.ref.id,
    maxIterations: 12,
    maxSeconds: 20,
    allowFlopBoardBlocking: true,
  });
  const preflight = await call("real_preflight", { specId: spec.ref.id });
  assert.equal(preflight.supported, true, preflight.reason);
  const start = await call("real_analysis_start", { specId: spec.ref.id });
  for (let i = 0; i < 250; i++) {
    const job = await call("real_analysis_get", { jobId: start.ref.id });
    if (job.status === "completed")
      return (
        url +
        "/solver/real?case=" +
        encodeURIComponent(c.ref.id) +
        "&job=" +
        encodeURIComponent(job.ref.id)
      );
    assert.ok(
      !["failed", "interrupted", "cancelled"].includes(job.status),
      job.error || job.status,
    );
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error("native tiny flop solve timed out");
}

async function audit(page) {
  return page.evaluate(() => {
    const root = document.querySelector("main[data-hu-skin]");
    const names = [
      ".fisher-hu-workbench",
      ".hu-path",
      ".hu-center",
      ".hu-right",
      ".hu-main-matrix",
      ".hu-rollup",
    ];
    const tracked = names.map((selector) => {
      const node = root.querySelector(selector);
      if (!node) throw Error("missing layout region: " + selector);
      return node;
    });
    const rgb = (value) =>
      (value.match(/[0-9.]+/g) || []).map(Number).slice(0, 4);
    const effective = (element) => {
      const layers = [];
      for (let n = element; n; n = n.parentElement) {
        const [r, g, b, a = 1] = rgb(getComputedStyle(n).backgroundColor);
        if (Number.isFinite(r)) layers.unshift([r, g, b, a]);
      }
      return layers.reduce(
        (base, [r, g, b, a]) =>
          [r, g, b].map(
            (component, index) => a * component + (1 - a) * base[index],
          ),
        [255, 255, 255],
      );
    };
    const luminance = (v) =>
      v.slice(0, 3).reduce((sum, n, i) => {
        const x = n / 255;
        return (
          sum +
          [0.2126, 0.7152, 0.0722][i] *
            (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
        );
      }, 0);
    const contrast = (x, y) => {
      const a = luminance(x),
        b = luminance(y);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    const selected = root.querySelector(
      ".hu-center .hu-tabs button[aria-pressed=true]",
    );
    const focus = document.activeElement;
    const style = getComputedStyle(focus);
    return {
      boxes: tracked.map((node) => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return [x, y, width, height];
      }),
      blurs: [root, ...tracked].map((n) => getComputedStyle(n).backdropFilter),
      viewport: [
        document.documentElement.scrollWidth - innerWidth,
        document.documentElement.scrollHeight - innerHeight,
        scrollY,
      ],
      actionValues: [
        ...root.querySelectorAll(".hu-rollup .hu-action-card"),
      ].map((node) => node.innerText.trim()),
      selectedColors: [
        getComputedStyle(selected).color,
        getComputedStyle(selected).backgroundColor,
        effective(selected),
      ],
      selectedContrast: contrast(
        rgb(getComputedStyle(selected).color),
        effective(selected),
      ),
      focusVisible: focus.matches(":focus-visible"),
      focusWidth: Number.parseFloat(style.outlineWidth),
      focusStyle: style.outlineStyle,
      focusContrast: contrast(
        rgb(style.outlineColor),
        effective(focus.parentElement),
      ),
      canvas: getComputedStyle(root).backgroundColor,
    };
  });
}

const labels = [
  ["glass", "蓝灰微玻璃"],
  ["silver", "雾银工作站"],
  ["felt", "纸牌与墨绿"],
];
const themes = [
  ["day", "日间"],
  ["night", "夜间"],
];
const exe =
  process.env.RIVERLINE_CHROMIUM ||
  [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  ].find((p) => fs.existsSync(p));
(async () => {
  let browser;
  try {
    const url = await solveTinyFlop(await ready);
    browser = await chromium.launch({ headless: true, executablePath: exe });
    const allEvidence = {};
    for (const [width, height] of [
      [1920, 912],
      [1280, 720],
      [1024, 576],
    ]) {
      const page = await browser.newPage({
        viewport: { width, height },
        reducedMotion: "no-preference",
      });
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(url);
      const app = page.locator("main[data-hu-skin]");
      const shell = app.locator(".fisher-hu-workbench");
      const styleSelect = app.getByRole("combobox", {
        name: "界面风格",
        exact: true,
      });
      const btn = (name) =>
        app.getByRole("button", { name, exact: true }).first();
      await expect(shell.locator(".hu-main-matrix button")).toHaveCount(169, {
        timeout: 25000,
      });
      await expect(app).toHaveAttribute("data-hu-skin", "glass");
      await expect(styleSelect).toHaveValue("glass");
      await expect(styleSelect.getByRole("option")).toHaveText(
        labels.map(([, name]) => name),
      );
      let baseline;
      const palettes = new Set();
      for (const [id, name] of labels) {
        await styleSelect.selectOption({ label: name });
        await expect(app).toHaveAttribute("data-hu-skin", id);
        for (const [tone, label] of themes) {
          await btn(label).click();
          await expect(btn(label)).toHaveAttribute("aria-pressed", "true");
          await expect(app).toHaveAttribute(
            "data-hu-visual",
            tone === "day" ? "day" : "matte",
          );
          await btn("日间").focus();
          await page.keyboard.press("Tab");
          await expect(btn("夜间")).toBeFocused();
          // Audit committed appearance, not the intermediate color interpolation.
          await page.evaluate(async () => {
            await new Promise((resolve) => requestAnimationFrame(resolve));
            const transitions = document.getAnimations().filter((animation) => {
              const end = animation.effect?.getComputedTiming().endTime;
              return Number.isFinite(end) && end <= 250;
            });
            await Promise.allSettled(
              transitions.map((animation) => animation.finished),
            );
          });
          const a = await audit(page);
          baseline ??= a;
          assert.deepEqual(a.actionValues, baseline.actionValues);
          assert(a.actionValues.length >= 2, "native sizing result missing");
          assert(
            a.boxes.every((box, i) =>
              box.every(
                (value, j) => Math.abs(value - baseline.boxes[i][j]) <= 1,
              ),
            ),
            JSON.stringify({
              id,
              tone,
              boxes: a.boxes,
              baseline: baseline.boxes,
            }),
          );
          assert.deepEqual(
            a.blurs,
            a.blurs.map(() => "none"),
            id + " broad backdrop blur",
          );
          assert(
            a.viewport[0] <= 2 && a.viewport[1] <= 2 && a.viewport[2] === 0,
            JSON.stringify(a.viewport),
          );
          assert(
            a.selectedContrast >= 4.5,
            id +
              "/" +
              tone +
              " selected text contrast: " +
              a.selectedContrast +
              " | " +
              JSON.stringify(a.selectedColors),
          );
          assert(
            a.focusVisible &&
              a.focusWidth >= 2 &&
              a.focusStyle !== "none" &&
              a.focusContrast >= 3,
            id + "/" + tone + " missing visible focus: " + JSON.stringify(a),
          );
          palettes.add(a.canvas);
          const key = id + "-" + tone + "-" + width + "x" + height;
          allEvidence[key] = a;
          await page.screenshot({
            path: path.join(out, key + ".png"),
            animations: "disabled",
          });
          const popup = app.locator(".hu-tools-popup");
          await btn("更多").click();
          await expect(popup).toBeVisible();
          const blur = await popup.evaluate(
            (e) => getComputedStyle(e).backdropFilter,
          );
          if (id === "glass") {
            assert.match(blur, /blur\([1-9][0-9.]*px\)/);
            if (width === 1280)
              await page.screenshot({
                path: path.join(out, key + "-popup.png"),
                animations: "disabled",
              });
          } else assert.equal(blur, "none");
          await page.emulateMedia({ reducedMotion: "reduce" });
          assert.equal(
            await popup.evaluate((e) => getComputedStyle(e).animationName),
            "none",
          );
          await page.keyboard.press("Escape");
          await expect(popup).toBeHidden();
          await expect(btn("更多")).toBeFocused();
          await page.emulateMedia({ reducedMotion: "no-preference" });
        }
      }
      assert.equal(
        palettes.size,
        labels.length * themes.length,
        "canvas palettes must be distinct",
      );
      await page.reload();
      await expect(app).toHaveAttribute("data-hu-skin", "felt");
      await expect(btn("夜间")).toHaveAttribute("aria-pressed", "true");
      assert.deepEqual(errors, []);
      console.log("PASS three HU skins × two themes:", width + "x" + height);
      await page.close();
    }
    fs.writeFileSync(
      path.join(out, "validation.json"),
      JSON.stringify(allEvidence, null, 2),
    );
    console.log("Evidence:", out);
  } finally {
    if (browser) await browser.close();
    child.kill("SIGTERM");
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
