import { setGlobalProxyFromEnv } from "node:http";

// Called once in the dedicated desktop Node process, before any connections.
// Pass explicit settings instead of inheriting the launcher's environment:
// credentials never appear in argv or in solver child environments.
export function installDesktopProxy(settings: {
  httpProxy?: string;
  httpsProxy?: string;
  noProxy?: string;
}) {
  if (!settings.httpProxy && !settings.httpsProxy) return;
  const bypass = ["localhost", "127.0.0.1", "[::1]", "::1", settings.noProxy ?? ""];
  try {
    return setGlobalProxyFromEnv({
      HTTP_PROXY: settings.httpProxy,
      HTTPS_PROXY: settings.httpsProxy,
      NO_PROXY: bypass.join(","),
    });
  } catch {
    // An invalid proxy must not prevent offline study or silently send an API
    // key directly. Local model endpoints still work.
    const direct = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
        throw Error("Invalid desktop proxy configuration");
      return direct(input, init);
    };
    return () => { globalThis.fetch = direct; };
  }
}
