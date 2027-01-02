// Keep the writer inside runtime.mjs. Its code comes only from this build,
// never from a workspace file, environment variable or imported study.
export async function bundlePolicyWriter(bundle, root) {
  const result = await bundle({
    stdin: {
      contents: [
        'import {parentPort, workerData} from "node:worker_threads"',
        'import {PolicyValueCache} from "./runtime/engines/policy-value-cache.ts"',
        "PolicyValueCache.serveWrites(parentPort, workerData)",
      ].join(";\n"),
      resolveDir: root,
    },
    bundle: true,
    write: false,
    metafile: true,
    platform: "node",
    format: "esm",
    target: "node24",
  });
  const { outputFiles, metafile } = result;
  if (
    outputFiles.length !== 1 ||
    Object.values(metafile.outputs).some((output) =>
      output.imports.some((dep) => !dep.path.startsWith("node:")),
    )
  )
    throw Error("Unexpected dependency in policy cache worker");
  return {
    inputs: metafile.inputs,
    url:
      "data:text/javascript;base64," +
      Buffer.from(outputFiles[0].contents).toString("base64"),
  };
}
