import re
from urllib.parse import urljoin, urlparse

from pydantic import BaseModel, Field
from scrapling.spiders import Response, Spider

from app.adapters.base import Adapter, AdapterError, LogFn

EMAIL_RE = re.compile(r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}")
MAILTO_LINK_RE = re.compile(r"\[([^\]]{2,60})\]\(mailto:([^)\s]+)\)")
SKIP_EXTENSIONS = (
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".svg",
    ".webp",
    ".pdf",
    ".zip",
    ".css",
    ".js",
    ".ico",
    ".woff",
    ".woff2",
    ".mp4",
)


class CompanyCrawlParams(BaseModel):
    url: str = Field(min_length=1)
    max_pages: int = Field(default=10, ge=1, le=50)


class CompanyCrawlSpider(Spider):
    name = "company_crawl"
    robots_txt_obey = True

    def __init__(self, start_url: str, max_pages: int) -> None:
        super().__init__()
        self.start_urls = [start_url]
        self.max_pages = max_pages
        self.start_host = urlparse(start_url).hostname or ""
        self.pages_crawled = 0

    async def parse(self, response: Response):
        self.pages_crawled += 1
        markdown = response.markdown()
        emails = sorted({match.lower() for match in EMAIL_RE.findall(markdown)})
        people = [
            {"name": name.strip(), "email": email.strip().lower()}
            for name, email in MAILTO_LINK_RE.findall(markdown)
        ]
        yield {
            "url": response.url,
            "title": response.css("title::text").get("") or "",
            "emails": emails,
            "people": people,
            "markdown": markdown,
        }
        if self.pages_crawled >= self.max_pages:
            return
        for href in response.css("a::attr(href)").getall():
            absolute = urljoin(response.url, href)
            parsed = urlparse(absolute)
            host = parsed.hostname or ""
            if parsed.scheme not in ("http", "https"):
                continue
            if host != self.start_host and not host.endswith(f".{self.start_host}"):
                continue
            if parsed.path.lower().endswith(SKIP_EXTENSIONS):
                continue
            yield response.follow(absolute, callback=self.parse)


class CompanyCrawlAdapter(Adapter):
    name = "company_crawl"
    params_model = CompanyCrawlParams

    async def run(self, params: BaseModel, log: LogFn) -> list[dict]:
        assert isinstance(params, CompanyCrawlParams)
        parsed = urlparse(params.url)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            raise AdapterError(f"invalid url: {params.url}")
        spider = CompanyCrawlSpider(start_url=params.url, max_pages=params.max_pages)
        items = []
        async for item in spider.stream():
            items.append(item)
            log("info", f"crawled {item['url']}")
        log("info", f"crawl finished: {len(items)} pages")
        return items
