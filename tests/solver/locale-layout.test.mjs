import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";

test("product styles do not use localized names as layout identifiers", () => {
  const root = "src";
  const violations = readdirSync(root, { recursive: true })
    .filter((path) => path.endsWith(".css"))
    .flatMap((path) => {
      const css = readFileSync(join(root, path), "utf8").replace(
        /\/\*[\s\S]*?\*\//g,
        "",
      );
      // Presence and state (e.g. aria-pressed) are not localized text.
      return [
        ...css.matchAll(/\[\s*(?:aria-label|title|placeholder)\s*[*^$~|]?=/gi),
      ].map((m) => path + ":" + css.slice(0, m.index).split("\n").length);
    });
  assert.deepEqual(
    violations,
    [],
    "Use stable data attributes or classes: " + violations.join(", "),
  );
});
