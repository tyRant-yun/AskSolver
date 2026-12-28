export const api = "https://api.github.com/repos/tyRant-yun/AskSolver/";

// Only the published-site workflow supplies this token. Pages, raw content
// and release download redirects must remain accessible anonymously.
export function readbackFetch(url, init = {}) {
  const token = process.env.PUBLISHED_SITE_API_TOKEN;
  if (!token || !new URL(url).href.startsWith(api)) return fetch(url, init);
  const headers = new Headers(init.headers);
  headers.set("Authorization", "Bearer " + token);
  return fetch(url, { ...init, headers, redirect: "error" });
}
