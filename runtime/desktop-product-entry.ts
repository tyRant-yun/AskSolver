import { fileURLToPath } from "node:url";
import { desktopResident, desktopStudy, type ResidentPin } from "./desktop-resident.ts";
import { runProductCli } from "./server.ts";

declare const __RIVERLINE_RESIDENT_PIN__: ResidentPin | null;
declare const __RIVERLINE_STUDY__: boolean;
const resident =
  typeof __RIVERLINE_RESIDENT_PIN__ !== "undefined" &&
  __RIVERLINE_RESIDENT_PIN__
    ? desktopResident(
        fileURLToPath(new URL(".", import.meta.url)),
        __RIVERLINE_RESIDENT_PIN__,
      )
    : {};
void runProductCli(
  process.argv.slice(2),
  true,
  fileURLToPath(new URL("./starter", import.meta.url)),
  typeof __RIVERLINE_STUDY__ !== "undefined" && __RIVERLINE_STUDY__
    ? desktopStudy(fileURLToPath(new URL(".", import.meta.url)),resident) : resident,
).catch((error) => {
  console.error(
    error instanceof Error
      ? error.message
      : "Riverline desktop failed to start",
  );
  process.exitCode = 1;
});
