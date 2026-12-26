import { join, resolve, toNamespacedPath } from "node:path";
import { desktopResident, desktopStudy } from "./desktop-resident.ts";
import { bindParallelCpu } from "./engines/native-distribution.ts";
import { compactPin, postflopPin, residentPin, solverFiles } from "./go-solver-assets.ts";

// Call once in the product Node process, before startRuntime. The host owns
// workspace selection, authorization and shutdown. Bot metadata and the rules
// helper resolve relative to the working directory, so reject another cwd.
export function goSolverOptions(root: string) {
  if (resolve(root).toLowerCase() !== process.cwd().toLowerCase())
    throw Error("Solver runtime directory mismatch");
  solverFiles(root);
  const python = join(root, "compact", "python", "python.exe");
  const resident = desktopResident(root, residentPin, undefined, () => python);
  // The hashed evaluator and its checksum can exceed MAX_PATH under versions/<sha>.
  // Give Python an extended local path only after checking the installation.
  // Otherwise Path.exists() can miss the DLL and try a development rebuild.
  const pythonRoot = toNamespacedPath(root);
  const study = desktopStudy(pythonRoot, resident, python);
  if (!study.studyHost || (!study.residentFlop && study.residentIssue !== "driver"))
    throw Error("Incomplete desktop solver installation");
  bindParallelCpu(join(root, "native"), postflopPin);
  process.env.ASKSOLVER_PYTHON = python;
  process.env.ASKSOLVER_BOT_PYTHON = python;
  return {
    ...study,
    compact: { root: pythonRoot, ...compactPin },
    parallelProduct: true as const,
    packagedStarter: join(root, "starter"),
    // Only the packaged reference journal is bound to this seed workspace.
    packagedStarterWorkspaceId: "independent-original-hu-cpu-desktop",
  };
}
