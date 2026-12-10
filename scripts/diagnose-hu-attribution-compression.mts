import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";

process.env.RIVERLINE_SOLVER_THREADS = "1";
const { AnalysisService } = await import("../runtime/service.ts");
const { DiskStore } = await import("../runtime/store.ts");
const { solverModel } = await import(
  "../contracts/solver/model-capabilities.ts"
);
const { getFixed } = await import("../runtime/analysis/real-service.ts");
const output = join(import.meta.dirname, "..", ".artifacts", "ev-diagnostic");
mkdirSync(output, { recursive: true });
const directory = mkdtempSync(join(output, "native-trace-"));
mkdirSync(directory, { recursive: true });
const service = new AnalysisService(new DiskStore(directory, "local"));
const raw = (tool, input = {}) =>
  service.executeAsync(
    tool,
    {
      workspaceId: "local",
      requestId: crypto.randomUUID(),
      expectedRevision: service.state.revision,
      ...input,
    },
    false,
  );
const call = async (tool, input = {}) => {
  const r = await raw(tool, input);
  if (!r.ok) throw Error(JSON.stringify({ tool, result: r }));
  return r.data;
};
const results = [];
try {
  for (const version of [8, 9]) {
    for (const variant of ["turn-root", "turn-child"]) {
      const flop = [
        { bet: "", raise: "" },
        { bet: "", raise: "" },
      ];
      const turn = [
        { bet: "50%", raise: "" },
        { bet: "50%", raise: "" },
      ];
      const river = [
        { bet: "50%,100%", raise: "300c1r" },
        { bet: "50%", raise: "" },
      ];
      const board =
        variant === "turn-root" ? ["Qh", "Qs", "Js", "6d"] : ["Qh", "Qs", "Js"];
      const ranges = [
        {
          AcAd: 10000,
          KcKd: 3900,
          AcKc: 5000,
          AhKh: 5000,
          AsKs: 5000,
          AdKd: 5000,
          JcJd: 4700,
          Tc9c: 2500,
          Th9h: 2500,
          Ts9s: 2500,
          Td9d: 2500,
          "2c2d": 930,
        },
        {
          AcAd: 2700,
          KcKd: 4400,
          AcKc: 8400,
          AhKh: 8400,
          AsKs: 8400,
          AdKd: 8400,
          JcJd: 1500,
          Tc9c: 7600,
          Th9h: 7600,
          Ts9s: 7600,
          Td9d: 7600,
          "4c5d": 710,
        },
      ];
      const c = await call("real_case_create", {
        name: "EV controls " + version + " " + variant,
        board,
        pot: 2000,
        stack: 6500,
        betPercent: "50",
        ranges,
        turn: {
          kind: solverModel(version).targetModel,
          streetMenus: { flop, turn, river },
        },
      });
      const spec = await call("real_spec_create", {
        caseId: c.ref.id,
        maxSeconds: 8,
        maxIterations: 30,
        targetNashConvPotFraction: 0.00001,
      });
      const start = await call("real_analysis_start", { specId: spec.ref.id });
      let j = start;
      for (
        let n = 0;
        n < 2000 &&
        !["completed", "failed", "interrupted", "cancelled"].includes(j.status);
        n++
      ) {
        await wait(20);
        j = await call("real_analysis_get", { jobId: start.ref.id });
      }
      if (j.status !== "completed") throw Error(JSON.stringify(j));
      const path =
        variant === "turn-root"
          ? []
          : [
              { kind: "action", index: 0 },
              { kind: "action", index: 0 },
              { kind: "deal", card: "6d" },
            ];
      const state = service.store.state;
      const solution = getFixed(state.real.solutions, j.result);
      const native = getFixed(state.artifacts, solution.native);
      const specFound = getFixed(state.real.specs, solution.spec);
      const query = {
        schemaVersion: version,
        nativeSha256: native.hash,
        inputSha256: specFound.inputHash,
        path: [],
        maxMemoryBytes: solverModel(version).maxMemoryBytes,
      };
      const run = spawnSync(
        join(
          import.meta.dirname,
          "..",
          "engines",
          "postflop",
          "target",
          "release",
          "query-session" + (process.platform === "win32" ? ".exe" : ""),
        ),
        [String(query.maxMemoryBytes + 32 * 1024 ** 2)],
        {
          input:
            [
              {
                operation: "open",
                file: join(service.store.directory, "blobs", native.hash),
                query,
              },
              { operation: "node", path },
              { operation: "attribution", path, limit: 4096 },
            ]
              .map((x) => JSON.stringify(x))
              .join("\n") + "\n",
          encoding: "utf8",
          windowsHide: true,
          maxBuffer: 8 * 1024 ** 2,
        },
      );
      if (run.status !== 0) throw Error(run.stderr);
      const [opened, current, attributed] = run.stdout
        .trim()
        .split("\n")
        .map((x) => JSON.parse(x));
      if (!opened.ok || !current.ok)
        throw Error(JSON.stringify({ opened, current }));
      const match = attributed.error?.match(
        /player=(\d+) combo=(\d+) probability=([^ ]+) EV=([^ ]+) expected=(.*)/,
      );
      const node = current.result.node;
      const nativeResult = match
        ? {
            player: +match[1],
            combo: node.privateCards[+match[1]][+match[2]],
            reach: node.compatibleWeights[+match[1]][+match[2]],
            probability: +match[3],
            deltaCbb: +match[4] - +match[5],
            expectedCbb: +match[5],
          }
        : attributed.ok
          ? {
              visitedNodes: attributed.result.attribution.visitedNodes,
              worstCbb: Math.max(
                ...attributed.result.attribution.sides.flatMap((s) =>
                  s.rows
                    .filter((row) => row.coverage === "available")
                    .map((row) => Math.abs(row.totalEv - row.nodeEv)),
                ),
              ),
            }
          : { nativeError: attributed.error };
      const record = {
        version,
        variant,
        status: j.status,
        nativeResult,
        outcomes: [],
      };
      for (const player of [0, 1]) {
        const result = await raw("real_ev_attribution", {
          solutionId: j.result.id,
          path,
          player,
          limit: 4096,
        });
        record.outcomes.push(
          result.ok
            ? { player, ok: true, visitedNodes: result.data.visitedNodes }
            : { player, ok: false, code: result.code, message: result.message },
        );
      }
      results.push(record);
      console.log(JSON.stringify(record));
      writeFileSync(
        join(directory, "results.json"),
        JSON.stringify(results, null, 2),
      );
    }
  }
} finally {
  await service.close();
}
