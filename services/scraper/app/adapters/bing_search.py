import asyncio
import base64
import hashlib
import re
from urllib.parse import parse_qs, quote_plus, urlparse

from pydantic import BaseModel, Field
from scrapling.fetchers import Fetcher, StealthyFetcher
from scrapling.parser import Selector

from app.adapters.base import Adapter, AdapterError, LogFn

_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
# Bing serves decoy SERPs (results for an unrelated query) unless the request
# carries a full set of browser locale signals; both fetch paths must send them.
_BROWSER_HEADERS = {
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "User-Agent": _UA,
    "Cookie": "_EDGE_V=1; MUID=b; SRCHD=AF=NOFORM; SRCHUID=V=2; SRCHHPGUSR=SRCHLANG=en",
}


class BingSearchParams(BaseModel):
    query: str = Field(min_length=1)
    max_results: int = Field(default=10, ge=1, le=50)


def resolve_serp_url(href: str) -> str:
    """Unwrap Bing's bing.com/ck/a tracking redirects into the target URL."""
    if "bing.com/ck/a" not in href:
        return href
    u = parse_qs(urlparse(href).query).get("u", [""])[0]
    if not u.startswith("a1"):
        return href
    payload = u[2:]
    payload += "=" * (-len(payload) % 4)
    try:
        decoded = base64.urlsafe_b64decode(payload).decode("utf-8")
    except (ValueError, UnicodeDecodeError):
        return href
    return decoded if decoded.startswith("http") else href


def _normalized_text(node) -> str:
    return re.sub(r"\s+", " ", node.get_all_text()).strip()


def parse_serp(html: str, max_results: int) -> list[dict]:
    page = Selector(html)
    items = []
    seen_urls: set[str] = set()
    for block in page.css("li.b_algo"):
        links = block.css("h2 a")
        if not links:
            continue
        href = resolve_serp_url(links[0].attrib.get("href", ""))
        if not href.startswith("http") or href in seen_urls:
            continue
        seen_urls.add(href)
        caption = block.css(".b_caption p")
        items.append(
            {
                "external_id": hashlib.sha1(href.encode()).hexdigest(),
                "title": _normalized_text(links[0]),
                "url": href,
                "snippet": _normalized_text(caption[0]) if caption else "",
            }
        )
        if len(items) >= max_results:
            break
    return items


def has_query_overlap(items: list[dict], query: str) -> bool:
    tokens = {t for t in re.findall(r"[a-z0-9]+", query.lower()) if len(t) >= 3}
    if not tokens:
        return True
    haystack = " ".join(f"{i['title']} {i['snippet']}".lower() for i in items)
    return any(token in haystack for token in tokens)


def _extract(page) -> list[dict]:
    if isinstance(getattr(page, "status", None), int) and page.status >= 400:
        raise AdapterError(f"bing returned HTTP {page.status}")
    html = page.body.decode("utf-8", errors="ignore")
    return parse_serp(html, 50)


async def _fetch_stealth(url: str) -> list[dict]:
    page = await asyncio.to_thread(
        StealthyFetcher.fetch,
        url,
        headless=True,
        locale="en-US",
        timezone_id="UTC",
        google_search=False,
        extra_headers=_BROWSER_HEADERS,
        useragent=_UA,
        wait_selector="li.b_algo",
        wait_selector_state="attached",
        network_idle=True,
        block_ads=True,
        retries=2,
    )
    return _extract(page)


async def _fetch_plain(url: str) -> list[dict]:
    page = await asyncio.to_thread(Fetcher.get, url, headers=_BROWSER_HEADERS)
    return _extract(page)


class BingSearchAdapter(Adapter):
    name = "bing"
    params_model = BingSearchParams

    async def run(self, params: BaseModel, log: LogFn) -> list[dict]:
        assert isinstance(params, BingSearchParams)
        url = (
            f"https://www.bing.com/search?q={quote_plus(params.query)}"
            f"&count={params.max_results}&mkt=en-US"
        )
        items: list[dict] = []
        last_problem = "no attempts made"
        for attempt in range(3):
            if attempt:
                await asyncio.sleep(3)
            fetcher = _fetch_stealth if attempt == 0 else _fetch_plain
            log("info", f"fetch attempt {attempt + 1} ({fetcher.__name__}) {url}")
            try:
                candidate = await fetcher(url)
            except Exception as exc:  # noqa: BLE001 - any fetch error is retryable
                last_problem = f"{type(exc).__name__}: {exc}"
                log("warning", f"fetch attempt {attempt + 1} failed: {last_problem}")
                continue
            if candidate and has_query_overlap(candidate, params.query):
                items = candidate
                break
            last_problem = "empty results" if not candidate else "decoy results"
            log("warning", f"fetch attempt {attempt + 1} yielded {last_problem}")
        else:
            raise AdapterError(f"bing SERP unusable after 3 attempts ({last_problem})")

        items = items[: params.max_results]
        log("info", f"parsed {len(items)} serp results")
        return items
