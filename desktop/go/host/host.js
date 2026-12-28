// Loaded before the built product module. API tokens never travel in a cookie or query string.
(() => {
  const raw = window.fetch.bind(window);
  const key = (async () => {
    const name = "asksolver.host";
    if (!/^#[a-f0-9]{64}$/.test(location.hash)) return sessionStorage.getItem(name);
    const ticket = location.hash.slice(1);
    history.replaceState(null, "", location.pathname + location.search);
    const reply = await raw("/_host/claim", {
      method: "POST", headers: {"X-Launch": ticket}, redirect: "error",
    });
    if (!reply.ok) throw Error("启动授权已失效，请重新打开 AskSolver。");
    const value = await reply.text();
    sessionStorage.setItem(name, value);
    if (reply.headers.get("X-AskSolver-Welcome") === "1") {
      document.documentElement.dataset.firstLaunch = "true";
      window.dispatchEvent(new Event("asksolver:first-launch"));
    }
    return value;
  })();
  window.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const native = request.method === "POST" &&
      (url.href === location.origin + "/_host/updates" || url.href === location.origin + "/_host/desktop");
    if (url.origin !== location.origin || (!url.pathname.startsWith("/api/") && !native)) return raw(request);
    request.headers.set("X-Host-Session", (await key) || "");
    return raw(request, {redirect:"error"});
  };
  // A held request survives background timer throttling. Page navigation closes it.
  let lease;
  async function hold() {
    const token = await key;
    if (!token || lease) return;
    const controller = lease = new AbortController();
    while (!controller.signal.aborted) {
      try {
        const response = await raw("/_host/window", {
          headers: {"X-Host-Session":token}, signal:controller.signal, redirect:"error",
        });
        if (!response.ok) return;
        await response.text();
      } catch {}
      if (!controller.signal.aborted) await new Promise(resolve=>setTimeout(resolve, 500));
    }
  }
  addEventListener("pagehide", () => { lease?.abort(); lease = undefined; });
  // A served HTML shell alone must not certify a broken JS bundle as ready.
  // Keep subsequent page leases independent of the active route.
  let mounted = false;
  const observer = new MutationObserver(connect);
  function connect() {
    if (!mounted && !document.querySelector(".product-header")) {
      observer.observe(document, {childList:true, subtree:true});
      return;
    }
    mounted = true;
    observer.disconnect();
    void hold();
  }
  addEventListener("pagehide", () => observer.disconnect());
  addEventListener("pageshow", connect);
})();
