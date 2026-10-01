import asyncio
import re
from contextlib import asynccontextmanager
from urllib.parse import urlparse

from fastapi import FastAPI, HTTPException
from scrapling.fetchers import Fetcher

from app.adapters import AdapterError
from app.jobs import JobStore
from app.models import FetchMarkdownRequest, FetchMarkdownResponse, ScrapeJobRequest, ScrapeJobView

CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")
MAX_MARKDOWN_CHARS = 500_000

store = JobStore()


@asynccontextmanager
async def lifespan(_: FastAPI):
    await store.start()
    yield
    await store.stop()


app = FastAPI(title="scraper", version="0.1.0", lifespan=lifespan)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/scrape-jobs", status_code=202)
def create_scrape_job(request: ScrapeJobRequest):
    try:
        job = store.create(request.adapter, request.params)
    except KeyError:
        raise HTTPException(status_code=422, detail=f"unknown adapter: {request.adapter}") from None
    except AdapterError as err:
        raise HTTPException(status_code=422, detail=str(err)) from err
    return {"jobId": job.id}


@app.get("/scrape-jobs/{job_id}", response_model=ScrapeJobView)
def get_scrape_job(job_id: str):
    job = store.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="job not found")
    return ScrapeJobView(
        jobId=job.id,
        adapter=job.adapter,
        status=job.status,
        results=job.results,
        log=job.log,
        error=job.error,
        createdAt=job.created_at,
    )


@app.post("/fetch-markdown", response_model=FetchMarkdownResponse)
async def fetch_markdown(request: FetchMarkdownRequest) -> FetchMarkdownResponse:
    parsed = urlparse(request.url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise HTTPException(status_code=422, detail="url must be http(s)")
    try:
        page = await asyncio.to_thread(Fetcher.get, request.url)
    except Exception as err:
        raise HTTPException(status_code=502, detail=f"fetch failed: {err}") from err
    markdown = CONTROL_CHARS.sub("", page.markdown())[:MAX_MARKDOWN_CHARS]
    return FetchMarkdownResponse(url=request.url, markdown=markdown)
