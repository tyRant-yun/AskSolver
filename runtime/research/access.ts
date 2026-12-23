import { projectEnv } from "../project-env.ts";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { z } from "zod";

const permission = z.enum(["read", "compute", "off"]);
type Scope = z.infer<typeof permission>;
/** Private to one live runtime. No credential from the general analysis API leaves this boundary. */
export function researchAccess(
  file = projectEnv("RESEARCH_FILE") ??
    join(
      process.env.LOCALAPPDATA ?? homedir(),
      "Riverline",
      "research-v1.json",
    ),
) {
  let scope: Scope = "off",
    token = "";
  function close() {
    const old = token;
    scope = "off";
    token = "";
    if (!old) return;
    try {
      if (JSON.parse(readFileSync(file, "utf8")).token === old) rmSync(file);
    } catch {
      /* Expired on server even if the file was removed or replaced. */
    }
  }
  function set(raw: unknown, port: number) {
    if (raw !== undefined) {
      const next = permission.parse(raw);
      if (next === "off") close();
      else {
        const key = randomUUID(),
          temp = file + "." + randomUUID() + ".tmp";
        mkdirSync(dirname(file), { recursive: true });
        try {
          writeFileSync(
            temp,
            JSON.stringify({
              url: "http://127.0.0.1:" + port,
              token: key,
              scope: next,
            }),
            { flag: "wx", mode: 0o600, flush: true },
          );
          renameSync(temp, file);
        } finally {
          rmSync(temp, { force: true });
        }
        scope = next;
        token = key;
      }
    }
    return {
      scope,
      command: process.execPath,
      args: [join(dirname(process.argv[1]), "research.cjs"), "mcp"],
    };
  }
  return {
    set,
    enabled: () => scope !== "off" && !!token,
    close,
    authorize: (value: string | undefined) =>
      token && value === "Bearer " + token ? scope : ("off" as const),
  };
}
