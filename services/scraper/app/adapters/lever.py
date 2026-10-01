from typing import Any

from pydantic import BaseModel, Field

from app.adapters.base import Adapter, AdapterError, LogFn
from app.httpjson import get_json


class LeverParams(BaseModel):
    company: str = Field(min_length=1)


def parse_postings(payload: Any) -> list[dict[str, Any]]:
    if not isinstance(payload, list):
        raise AdapterError("lever response is not a list")
    items = []
    for posting in payload:
        categories = posting.get("categories") or {}
        items.append(
            {
                "external_id": str(posting.get("id", "")),
                "title": posting.get("text") or "",
                "url": posting.get("hostedUrl") or "",
                "location": categories.get("location") or None,
                "department": categories.get("department") or None,
                "raw": posting,
            }
        )
    return items


class LeverAdapter(Adapter):
    name = "lever"
    params_model = LeverParams

    async def run(self, params: BaseModel, log: LogFn) -> list[dict[str, Any]]:
        assert isinstance(params, LeverParams)
        url = f"https://api.lever.co/v0/postings/{params.company}?mode=json"
        log("info", f"GET {url}")
        payload = await get_json(url)
        items = parse_postings(payload)
        log("info", f"parsed {len(items)} lever postings")
        return items
