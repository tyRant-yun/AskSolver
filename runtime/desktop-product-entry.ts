import { fileURLToPath } from "node:url";
import {
  desktopResident,
  desktopStudy,
  type ResidentPin,
} from "./desktop-resident.ts";
import { runProductCli } from "./server.ts";

declare const __RIVERLINE_RESIDENT_PIN__: ResidentPin | null;
declare const __RIVERLINE_STUDY__: boolean;
declare const __COMPACT_TRIAL__: { pin: string; adapter: string } | null;
const trialPython =
  typeof __COMPACT_TRIAL__ !== "undefined" && __COMPACT_TRIAL__
    ? fileURLToPath(new URL("./compact/python/python.exe", import.meta.url))
    : undefined;
if (trialPython) process.env.ASKSOLVER_PYTHON = trialPython;
const resident =
  typeof __RIVERLINE_RESIDENT_PIN__ !== "undefined" &&
  __RIVERLINE_RESIDENT_PIN__
    ? desktopResident(
        fileURLToPath(new URL(".", import.meta.url)),
        __RIVERLINE_RESIDENT_PIN__,
        undefined,
        trialPython ? () => trialPython : undefined,
      )
    : {};
void runProductCli(
  process.argv.slice(2),
  true,
  fileURLToPath(new URL("./starter", import.meta.url)),
  typeof __RIVERLINE_STUDY__ !== "undefined" && __RIVERLINE_STUDY__
    ? desktopStudy(
        fileURLToPath(new URL(".", import.meta.url)),
        resident,
        trialPython,
      )
    : resident,
  false,
  typeof __COMPACT_TRIAL__ !== "undefined" && __COMPACT_TRIAL__
    ? {
        root: fileURLToPath(new URL(".", import.meta.url)),
        ...__COMPACT_TRIAL__,
      }
    : undefined,
).catch((error) => {
  console.error(
    error instanceof Error
      ? error.message
      : "AskSolver desktop failed to start",
  );
  process.exitCode = 1;
});
