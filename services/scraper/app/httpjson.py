from typing import Any

import httpx

TIMEOUT = httpx.Timeout(30.0, connect=10.0)


async def get_json(url: str, **kwargs: Any) -> Any:
    async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=True) as client:
        response = await client.get(url, **kwargs)
        response.raise_for_status()
        return response.json()


async def post_json(url: str, **kwargs: Any) -> Any:
    async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=True) as client:
        response = await client.post(url, **kwargs)
        response.raise_for_status()
        return response.json()
