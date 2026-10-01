from typing import Any

from pydantic import BaseModel, Field

from app.adapters.base import Adapter, AdapterError, LogFn
from app.httpjson import get_json


class AshbyParams(BaseModel):
    board_name: str = Field(min_length=1)


def parse_job_board(payload: dict[str, Any]) -> list[dict[str, Any]]:
    jobs = payload.get("jobs")
    if not isinstance(jobs, list):
        raise AdapterError("ashby response missing jobs list")
    items = []
    for job in jobs:
        location = job.get("location")
        if isinstance(location, dict):
            location = location.get("name")
        items.append(
            {
                "external_id": str(job.get("id", "")),
                "title": job.get("title") or "",
                "url": job.get("jobUrl") or "",
                "location": location or None,
                "raw": job,
            }
        )
    return items


class AshbyAdapter(Adapter):
    name = "ashby"
    params_model = AshbyParams

    async def run(self, params: BaseModel, log: LogFn) -> list[dict[str, Any]]:
        assert isinstance(params, AshbyParams)
        url = f"https://api.ashbyhq.com/posting-api/job-board/{params.board_name}"
        log("info", f"GET {url}")
        payload = await get_json(url)
        items = parse_job_board(payload)
        log("info", f"parsed {len(items)} ashby jobs")
        return items
