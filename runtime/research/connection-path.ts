import { homedir } from "node:os";
import { join } from "node:path";
import { projectEnv } from "../project-env.ts";

// The desktop and bundled CLI must discover the same live grant, scoped to this channel.
export function researchConnectionPath() {
  return projectEnv("RESEARCH_FILE") ??
    join(process.env.LOCALAPPDATA ?? homedir(), "AskSolver", "DesktopV1", "data", "research-v1.json");
}
