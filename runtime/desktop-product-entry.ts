import { runProductCli } from "./server.ts";

void runProductCli(process.argv.slice(2), true).catch(error => {
  console.error(error instanceof Error ? error.message : "Riverline desktop failed to start");
  process.exitCode = 1;
});
