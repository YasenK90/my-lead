# Writing a Source Adapter

A source adapter has two halves that must both be registered:

1. **Python (scraper service)** — fetches the source and returns raw result items.
2. **Web app** — validates the adapter name/params, maps result items into leads, and renders the form on the Sources page.

Until both halves exist, the adapter is invisible: `POST /api/sources` rejects unknown names with `422 Unknown adapter`.

## Part 1 — the Python interface

Every adapter implements `app.adapters.base.Adapter`:

```python
class Adapter(ABC):
    name: str                      # registry key, e.g. "greenhouse"
    params_model: type[BaseModel]  # pydantic model validating the params dict

    @abstractmethod
    async def run(self, params: BaseModel, log: LogFn) -> list[dict[str, Any]]: ...
```

- `params_model` is validated by the job store before `run` is called (`validate_params`), so invalid params fail fast with `AdapterError` — usually you only need `Field(min_length=1)`-style constraints.
- `log(level, msg)` appends to the job log the user sees on the Sources page (`"info" | "warning" | "error"`).
- Raise `AdapterError("human message")` for bad upstream responses; it surfaces as a clean `422`/failed job instead of a traceback.
- Register the instance in `services/scraper/app/adapters/__init__.py` by adding it to the `ADAPTERS` tuple — the registry test asserts every adapter's `name` matches its key.

### Result contract

The web side maps items differently per family — follow the shape of the closest existing adapter:

| Family | Existing adapters | Item shape |
|--------|-------------------|------------|
| Board APIs | `greenhouse`, `lever`, `ashby` | `{"external_id", "title", "url", "location"?, "updated_at"?, "raw"}` |
| Web search | `bing` | `{"external_id"?, "url", "title", "raw"}` (external_id defaults to a URL hash) |
| Site crawl | `company_crawl` | `{"url", "title", "emails": [], "people": [{"name", "email"}], "markdown"}` |

`external_id` + `adapter` form a unique `LeadSourceRecord` key — re-running the adapter **skips** items already ingested instead of duplicating leads.

## Part 2 — web registration (three files)

### 1. `apps/web/src/lib/sources-schema.ts` — name + params validation

```ts
export const SOURCE_ADAPTERS = ["greenhouse", "lever", "ashby", "bing", "company_crawl", "myboard"] as const;

export const sourceParamsSchema: Record<SourceAdapter, z.ZodType> = {
  // ...
  myboard: z.object({ company: z.string().min(1) }),
};
```

### 2. `apps/web/src/lib/ingest/ingestResults.ts` — items → leads

Add a branch in `toIngestItems(adapter, params, results)` that turns each raw item into an `IngestItem`:

```ts
export type IngestItem = {
  externalId: string;   // stable per-source id (dedupe key)
  sourceUrl: string;    // link back to the posting/page
  name: string;         // becomes Lead.name
  email: string | null; // when the source yields people
  domain: string | null;
  companyName: string | null;
  raw: Record<string, unknown>;
};
```

> **Gotcha:** `toIngestItems` returns an empty list for unhandled adapters — the job will report `DONE … 0 ingested` with no error if you forget this branch.

### 3. `apps/web/src/app/(app)/sources/sources-client.tsx` — the form

```ts
const ADAPTER_LABELS: Record<SourceAdapter, string> = {
  // ...
  myboard: "MyBoard postings",
};

const PARAM_FIELDS: Record<SourceAdapter, { key: string; label: string; placeholder?: string; type?: "text" | "number" }[]> = {
  // ...
  myboard: [{ key: "company", label: "Company slug", placeholder: "acme" }],
};
```

These are `Record<SourceAdapter, …>` types — TypeScript fails the build if you add a name to `SOURCE_ADAPTERS` without the label/fields entries.

## Worked example: `myboard`

A fictional board API returning `GET https://api.exampleboard.dev/v1/jobs?company=<slug>`.

### 1. `services/scraper/app/adapters/myboard.py`

```python
from typing import Any

from pydantic import BaseModel, Field

from app.adapters.base import Adapter, AdapterError, LogFn
from app.httpjson import get_json


class MyboardParams(BaseModel):
    company: str = Field(min_length=1)


def parse_jobs(payload: dict[str, Any]) -> list[dict[str, Any]]:
    jobs = payload.get("jobs")
    if not isinstance(jobs, list):
        raise AdapterError("myboard response missing jobs list")
    items = []
    for job in jobs:
        external_id = str(job.get("id", ""))
        title = job.get("title") or ""
        if not external_id or not title:
            continue
        items.append(
            {
                "external_id": external_id,
                "title": title,
                "url": job.get("url") or "",
                "location": job.get("location"),
                "raw": job,
            }
        )
    return items


class MyboardAdapter(Adapter):
    name = "myboard"
    params_model = MyboardParams

    async def run(self, params: BaseModel, log: LogFn) -> list[dict[str, Any]]:
        assert isinstance(params, MyboardParams)
        url = f"https://api.exampleboard.dev/v1/jobs?company={params.company}"
        log("info", f"GET {url}")
        payload = await get_json(url)
        items = parse_jobs(payload)
        log("info", f"parsed {len(items)} myboard jobs")
        return items
```

### 2. Register it — `services/scraper/app/adapters/__init__.py`

```python
from app.adapters.myboard import MyboardAdapter

for _adapter in (
    GreenhouseAdapter(),
    LeverAdapter(),
    AshbyAdapter(),
    BingSearchAdapter(),
    CompanyCrawlAdapter(),
    MyboardAdapter(),
):
    ADAPTERS[_adapter.name] = _adapter
```

### 3. Validate params — `apps/web/src/lib/sources-schema.ts`

```ts
export const SOURCE_ADAPTERS = ["greenhouse", "lever", "ashby", "bing", "company_crawl", "myboard"] as const;
// inside sourceParamsSchema:
myboard: z.object({ company: z.string().min(1) }),
```

### 4. Map results — `apps/web/src/lib/ingest/ingestResults.ts`

```ts
if (adapter === "myboard") {
  const company = asString(params.company);
  for (const r of results) {
    const externalId = asString(r.external_id);
    const title = asString(r.title);
    if (!externalId || !title) continue;
    items.push({
      externalId,
      sourceUrl: asString(r.url),
      name: title,
      email: null,
      domain: null,
      companyName: company || null,
      raw: r,
    });
  }
  return items;
}
```

### 5. Form UI — `apps/web/src/app/(app)/sources/sources-client.tsx`

```ts
const ADAPTER_LABELS: Record<SourceAdapter, string> = { /* ... */ myboard: "MyBoard postings" };
const PARAM_FIELDS: Record<SourceAdapter, …> = { /* ... */ myboard: [{ key: "company", label: "Company slug", placeholder: "acme" }] };
```

### 6. Tests — `services/scraper/tests/test_adapters.py`

Keep parsing logic in a free function (like `parse_jobs` above) so it can be tested against a fixture without network:

```python
def test_myboard_parse() -> None:
    items = parse_jobs(load_fixture("myboard.json"))
    assert len(items) == 2
    assert items[0]["external_id"]
```

Drop the fixture in `services/scraper/tests/fixtures/`. The existing registry and interface-conformance tests pick up the new adapter automatically.

## Compliance rules for new adapters

- **No LinkedIn** (and no other login-gated or ToS-prohibited sources) — public APIs, search, and your own/crawl-permitted sites only.
- **Crawlers must obey `robots.txt`** — set `robots_txt_obey = True` on any new `Spider` subclass (Scrapling's engine then skips disallowed URLs and honors `Crawl-delay`); there is a regression test guarding this for `company_crawl`.
- **Be polite** — respect `max_pages`/`max_results` bounds and rate-limit yourself; prefer official JSON APIs over HTML scraping when both exist.
- Emails harvested by crawls still flow through the same suppression list on send — opt-outs are enforced downstream regardless of source.
