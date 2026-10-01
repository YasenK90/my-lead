from typing import Any

from pydantic import BaseModel, Field

from app.adapters.base import Adapter, AdapterError, LogFn
from app.httpjson import get_json


class GreenhouseParams(BaseModel):
    board_token: str = Field(min_length=1)


def parse_jobs(payload: dict[str, Any]) -> list[dict[str, Any]]:
    jobs = payload.get("jobs")
    if not isinstance(jobs, list):
        raise AdapterError("greenhouse response missing jobs list")
    items = []
    for job in jobs:
        location = job.get("location")
        if isinstance(location, dict):
            location = location.get("name")
        items.append(
            {
                "external_id": str(job.get("id", "")),
                "title": job.get("title") or "",
                "url": job.get("absolute_url") or "",
                "location": location or None,
                "updated_at": job.get("updated_at") or None,
                "raw": job,
            }
        )
    return items


class GreenhouseAdapter(Adapter):
    name = "greenhouse"
    params_model = GreenhouseParams

    async def run(self, params: BaseModel, log: LogFn) -> list[dict[str, Any]]:
        assert isinstance(params, GreenhouseParams)
        url = f"https://boards-api.greenhouse.io/v1/boards/{params.board_token}/jobs?content=false"
        log("info", f"GET {url}")
        payload = await get_json(url)
        items = parse_jobs(payload)
        log("info", f"parsed {len(items)} greenhouse jobs")
        return items
