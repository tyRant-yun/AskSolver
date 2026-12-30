"""Check public discovery signals without running JavaScript or using a search API.

Run from the project root. No authentication or third-party requests.
  python scripts/site/audit-search.py
  python scripts/site/audit-search.py --live --json <new-private-report.json>
This checks crawlable inputs. Only webmaster reports can confirm indexing.
"""
import argparse
from collections import Counter, deque
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from hashlib import sha256
from html.parser import HTMLParser
import json
from pathlib import Path
import re
from urllib.error import HTTPError, URLError
from urllib.parse import urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, build_opener, Request
from xml.etree import ElementTree as ET

HOST = "https://tyrant-yun.github.io/"
BASE = HOST + "AskSolver/"
MAX = 2_000_000
ALT = "{http://www.w3.org/1999/xhtml}link"
NS = "{http://www.sitemaps.org/schemas/sitemap/0.9}"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def fetch(url):
    req = Request(url, headers={"User-Agent": "AskSolver-site-check/1.0"})
    with build_opener(NoRedirect).open(req, timeout=20) as response:
        if response.status != 200:
            raise ValueError(f"Unexpected status {response.status}: {url}")
        if "noindex" in response.headers.get("X-Robots-Tag", "").lower():
            raise ValueError(f"Unexpected noindex header: {url}")
        raw = response.read(MAX + 1)
        if len(raw) > MAX:
            raise ValueError(f"Response too large: {url}")
        return raw


class Page(HTMLParser):
    def __init__(self, raw):
        super().__init__()
        self.links, self.ids, self.canonicals, self.schemas = [], [], [], []
        self.alts, self.meta, self.language = {}, {}, ""
        self.h1 = 0
        self.title, self.body, self.jsonld = "", "", None
        self.within_body = self.within_title = self.hidden = False
        self.feed(raw.decode("utf-8"))
        self.close()

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "html":
            self.language = a.get("lang")
        if tag == "meta":
            self.meta[a.get("name", a.get("property"))] = a.get("content", "")
        if tag == "link" and a.get("rel") == "canonical":
            self.canonicals.append(a.get("href"))
        if tag == "link" and a.get("hreflang"):
            self.alts[a["hreflang"]] = a.get("href")
        if tag == "body":
            self.within_body = True
        if tag == "title":
            self.within_title = True
        if tag == "script" and a.get("type") == "application/ld+json":
            self.jsonld = ""
        if tag in ("script", "style", "noscript", "template"):
            self.hidden = True
        if self.within_body and not self.hidden:
            if tag == "h1":
                self.h1 += 1
            if tag == "a" and a.get("href"):
                self.links.append(a["href"])
            if a.get("id"):
                self.ids.append(a["id"])

    def handle_endtag(self, tag):
        if tag == "title":
            self.within_title = False
        if tag == "script" and self.jsonld is not None:
            self.schemas.append(json.loads(self.jsonld))
            self.jsonld = None
        if tag in ("script", "style", "noscript", "template"):
            self.hidden = False
        if tag == "body":
            self.within_body = False

    def handle_data(self, data):
        if self.within_title:
            self.title += data
        if self.jsonld is not None:
            self.jsonld += data
        if self.within_body and not self.hidden:
            self.body += data.strip()


def audit(root, live=False):
    def get(path):
        local = root / (path + "index.html" if path == "" or path.endswith("/") else path)
        return fetch(BASE + path) if live else local.read_bytes()

    errors, warnings = [], []
    report = dict(timestamp=datetime.now(timezone.utc).isoformat(), base=BASE,
                  source="public" if live else "local", issues=errors, warnings=warnings)
    sitemap = get("sitemap.xml")
    nodes = ET.fromstring(sitemap).findall(NS + "url")
    urls = [n.findtext(NS + "loc", "") for n in nodes]
    if not 1 <= len(urls) <= 300 or len(urls) != len(set(urls)) or BASE not in urls:
        raise ValueError("Empty, oversized, duplicate or missing root in sitemap")
    if not all(u.startswith(BASE) and re.fullmatch(r"(?:[a-z0-9-]+/)*", u[len(BASE):]) for u in urls):
        raise ValueError("Unexpected site origin or path")
    routes = {url[len(BASE):]: n for url, n in zip(urls, nodes)}
    if not live:
        for f in root.rglob("index.html"):
            path = f.relative_to(root).as_posix().removesuffix("index.html")
            if path not in routes and "noindex" not in Page(f.read_bytes()).meta.get("robots",""):
                errors.append("Indexable HTML missing from sitemap: "+path)
    if live:
        try:
            rules = fetch(HOST + "robots.txt").decode()
        except HTTPError as exc:
            if exc.code != 404:
                raise
            rules = ""
        report["rootRobots"] = rules.splitlines()
        if BASE+"sitemap.xml" not in rules:
            warnings.append("Host robots.txt does not advertise the product sitemap")
        for line in rules.splitlines():
            if re.match(r"^\s*disallow\s*:\s*/", line, flags=re.I):
                warnings.append("Review host crawler rule: "+line[:100])
    index = get("llms.txt").decode()
    if "River tutorial" in index or "AA and QQ versus KK" in index:
        errors.append("AI index describes an obsolete tutorial")
    with ThreadPoolExecutor(max_workers=4) as pool:
        data = dict(zip(routes, pool.map(get, routes)))
    pages = {path: Page(raw) for path, raw in data.items()}
    graph = {path: set() for path in routes}
    rows = []
    for path, page in pages.items():
        url = BASE + path
        slug = path.removeprefix("en/")
        expected = {"zh-Hans": BASE + slug, "en": BASE+"en/"+slug, "x-default": BASE+slug}
        sitemap_alts = {e.get("hreflang"): e.get("href") for e in routes[path].findall(ALT)}
        tests = {
            "canonical": page.canonicals == [url],
            "alternates": page.alts == expected == sitemap_alts and all(v in urls for v in expected.values()),
            "language": page.language == ("en" if path.startswith("en/") else "zh-Hans"),
            "indexability": not re.search(r"(noindex|none|nosnippet)",page.meta.get("robots",""),re.I),
            "headings": page.h1 == 1,
            "title and summary": page.title and page.meta.get("description"),
            "sharing": page.meta.get("og:url") == url and page.meta.get("og:image","").startswith(BASE),
            "unique anchors": len(page.ids) == len(set(page.ids)),
            "structured data": page.schemas and all(s.get("@type") for s in page.schemas),
            "static copy": len(page.body) > 140,
        }
        if slug in ("about/", "learn/", "mcp/", "gpu-memory/", "quick-start/"):
            tests["AI navigation"] = url in index
        for key, ok in tests.items():
            if not ok:
                errors.append(f"{url} — {key}")
        for href in page.links:
            target = urljoin(url, href)
            if not target.startswith(BASE):
                continue
            dest = urlsplit(target)
            ref = dest.path[len(urlsplit(BASE).path):]
            if ref and not ref.endswith("/"):
                continue
            if ref not in pages:
                errors.append(f"{url} — unknown route {ref}")
                continue
            if dest.fragment and dest.fragment not in pages[ref].ids:
                errors.append(f"{url} — missing anchor {href}")
            if not dest.query:
                graph[path].add(ref)
        rows.append(dict(url=url, title=page.title, description=page.meta.get("description"),
                         staticChars=len(page.body), schemas=[s["@type"] for s in page.schemas if s.get("@type")],
                         sha256=sha256(data[path]).hexdigest()))
    depths = {"": 0}
    pending = deque(depths)
    while pending:
        key = pending.popleft()
        for dest in sorted(graph[key]):
            if dest not in depths:
                depths[dest] = depths[key]+1
                pending.append(dest)
    for row in rows:
        path = row["url"][len(BASE):]
        row["clicksFromRoot"] = depths.get(path)
        if path not in depths:
            errors.append("No plain-link path from home: "+path)
    for k in ["title","description"]:
        for value, count in Counter(r[k] for r in rows).items():
            if count > 1:
                errors.append(f"{count} duplicate {k} values: {value}")
    report.update(pageCount=len(rows), linked=len(depths), pages=rows,
                  maxDepth=max(depths.values()), sitemapSHA256=sha256(sitemap).hexdigest())
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--json", type=Path, help="Write a new private snapshot outside the public site")
    parser.add_argument("--base-dir", type=Path, default=Path("site"))
    args = parser.parse_args()
    if args.json and (args.json.resolve().is_relative_to(args.base_dir.resolve()) or
                      args.json.resolve().is_relative_to(Path("site").resolve())):
        parser.error("Keep audit results outside the website")
    try:
        result = audit(args.base_dir, args.live)
    except (OSError, URLError, ValueError, ET.ParseError) as error:
        parser.exit(2, f"Could not finish the audit: {error}\n")
    if args.json:
        with args.json.open("x", encoding="utf8") as f:
            json.dump(result, f, ensure_ascii=False, indent=2)
    print(result["source"], result["pageCount"], "URLs,", result["linked"], "linked,",
          result["maxDepth"], "clicks maximum")
    for warning in result["warnings"]:
        print("REVIEW", warning)
    for error in result["issues"]:
        print("FAIL", error)
    return int(bool(result["issues"]))


if __name__ == "__main__":
    raise SystemExit(main())
