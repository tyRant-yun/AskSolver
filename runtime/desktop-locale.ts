import { randomUUID } from "node:crypto";
import {
  lstatSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { IncomingHttpHeaders } from "node:http";
import {
  isProductLocale,
  languageDefault,
  type ProductLocale,
} from "../contracts/product-locale.ts";

const schema = "asksolver.ui-locale/1";
export const preferencePath = "/api/product/ui-locale/v1";

export function desktopLocale(directory: string, systemLanguage: string) {
  const file = join(directory, "ui-locale.v1.json");
  // This is a preference-write capability only, never the general tool/session token.
  const capability = randomUUID();
  const system = languageDefault(systemLanguage);
  let selected: ProductLocale | null = null;
  try {
    const stat = lstatSync(file);
    if (stat.isFile() && !stat.isSymbolicLink() && stat.size <= 256) {
      const value = JSON.parse(readFileSync(file, "utf8"));
      if (value?.schema === schema && isProductLocale(value.locale))
        selected = value.locale;
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT")
      console.warn(
        "UI locale preference could not be read; using the system language.",
      );
  }
  return {
    embed(html: string) {
      // All attribute values are server-owned enums/UUID. No script, external origin or general file path.
      return html.replace(
        /<html\b([^>]*)>/i,
        (_, attrs: string) =>
          `<html${attrs.replace(/\slang="[^"]*"/i, "")} lang="${selected ?? system}" data-locale-cap="${capability}" data-locale-system="${system}" data-locale-choice="${selected ?? ""}">`,
      );
    },
    update(method: string | undefined, headers: IncomingHttpHeaders) {
      const mode = headers["x-asksolver-locale-mode"],
        choice = headers["x-asksolver-ui-locale"];
      if (method !== "POST") return { status: 405 };
      if (
        !headers.origin ||
        headers.origin !== `http://${headers.host}` ||
        headers["x-asksolver-locale-cap"] !== capability
      )
        return { status: 403 };
      if (!isProductLocale(choice) || (mode !== "select" && mode !== "migrate"))
        return { status: 400 };
      if (selected !== choice && !(mode === "migrate" && selected !== null)) {
        const tmp = file + "." + randomUUID() + ".tmp";
        try {
          writeFileSync(tmp, JSON.stringify({ schema, locale: choice }), {
            flag: "wx",
            mode: 0o600,
          });
          renameSync(tmp, file);
          selected = choice;
        } catch {
          return { status: 503 };
        } finally {
          try {
            rmSync(tmp, { force: true });
          } catch {
            /* Failed writes never become live preferences. */
          }
        }
      }
      return { status: 200, locale: selected };
    },
  };
}
