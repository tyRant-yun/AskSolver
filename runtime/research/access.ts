import { projectEnv } from "../project-env.ts";
import { randomBytes, randomUUID } from "node:crypto";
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
type Rotate = (grant?: { key: Buffer; scope: Exclude<Scope, "off"> }) => void;
/** Private to one live runtime. No credential from the general analysis API leaves this boundary. */
export function researchAccess(
  // Only the desktop bootstrap selects its grant file. A standalone HTTP
  // fixture without an explicit file must never overwrite DesktopV1 data.
  file = projectEnv("RESEARCH_FILE"),
) {
  let scope: Scope = "off",
    token = "";
  let pipe: { id: string; rotate: Rotate } | undefined;
  let stopped = false;
  function close() {
    const old = token;
    scope = "off";
    token = "";
    pipe?.rotate();
    if (!old || !file) return;
    try {
      if (JSON.parse(readFileSync(file, "utf8")).token === old) rmSync(file);
    } catch {
      /* Expired on server even if the file was removed or replaced. */
    }
  }
  // Register once, before desktop requests are admitted. The old secret is
  // invalidated even if a new grant has exactly the same scope.
  function bindResearchPipe(id: string, rotate: Rotate) {
    if (pipe || token || !/^[a-f0-9]{64}$/.test(id))
      throw Error("Invalid research pipe");
    pipe = { id, rotate };
    return () => {
      stopped = true;
      close();
    };
  }
  function set(raw: unknown, port?: number) {
    if (stopped) throw Error("Research closed");
    if (raw !== undefined) {
      const next = permission.parse(raw);
      if (next === "off") close();
      else {
        // A failed downgrade must never leave the more powerful grant live.
        if (pipe && scope === "compute" && next === "read") close();
        const valid = pipe || (!!port && Number.isInteger(port) && port > 0 && port <= 65535);
        if (!file || !valid)
          throw Error("Research scope or endpoint unavailable");
        const key = pipe ? randomBytes(32).toString("hex") : randomUUID(),
          temp = file + "." + randomUUID() + ".tmp";
        mkdirSync(dirname(file), { recursive: true });
        try {
          writeFileSync(
            temp,
            JSON.stringify({
              ...(pipe ? { pipe: pipe.id } : { url: "http://127.0.0.1:" + port }),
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
        pipe?.rotate({ key: Buffer.from(key, "hex"), scope: next });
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
    bindResearchPipe,
    capture() {
      const issued = token;
      return () => !!issued && token === issued;
    },
    enabled: () => scope !== "off" && !!token,
    close,
    authorize: (value: string | undefined) =>
      !pipe && token && value === "Bearer " + token ? scope : ("off" as const),
  };
}
