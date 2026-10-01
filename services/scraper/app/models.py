from typing import Any, Literal

from pydantic import BaseModel, Field

JobStatus = Literal["queued", "running", "done", "failed"]


class ScrapeJobRequest(BaseModel):
    adapter: str = Field(min_length=1)
    params: dict[str, Any] = Field(default_factory=dict)


class LogEntry(BaseModel):
    ts: str
    level: str
    msg: str


class ScrapeJobView(BaseModel):
    jobId: str
    adapter: str
    status: JobStatus
    results: list[dict[str, Any]]
    log: list[LogEntry]
    error: str | None = None
    createdAt: str


class FetchMarkdownRequest(BaseModel):
    url: str = Field(min_length=1)


class FetchMarkdownResponse(BaseModel):
    url: str
    markdown: str
