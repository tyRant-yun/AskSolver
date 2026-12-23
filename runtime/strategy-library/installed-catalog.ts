import { projectEnv } from "../project-env.ts";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { z } from "zod";

const identity = z
  .object({
    id: z.string().min(1),
    version: z.string().min(1),
  })
  .strict();
const installation = z
  .object({
    schema: z.literal("riverline-strategy-installation/1"),
    studyPreflop: identity,
    packages: z.array(
      identity
        .extend({
          format: z.literal("riverline-hu-blueprint/1"),
          directory: z.string().min(1),
        })
        .strict(),
    ),
  })
  .strict();

/** Installation locations only. The package's own manifest remains its source authority. */
export function studyPreflopPackage(
  catalogFile = projectEnv("STRATEGY_CATALOG") ??
    "config/strategy-library.json",
) {
  const file = resolve(catalogFile);
  const catalog = installation.parse(JSON.parse(readFileSync(file, "utf8")));
  const matches = catalog.packages.filter(
    (p) =>
      p.id === catalog.studyPreflop.id &&
      p.version === catalog.studyPreflop.version,
  );
  if (matches.length !== 1)
    throw Error(
      `翻前策略安装登记须唯一匹配 ${catalog.studyPreflop.id}@${catalog.studyPreflop.version}；未改用其他来源`,
    );
  return {
    ...matches[0],
    directory: resolve(dirname(file), matches[0].directory),
  };
}
