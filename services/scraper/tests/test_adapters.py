import base64
import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.adapters import ADAPTERS
from app.adapters.ashby import parse_job_board
from app.adapters.base import Adapter, AdapterError
from app.adapters.bing_search import has_query_overlap, parse_serp, resolve_serp_url
from app.adapters.company_crawl import CompanyCrawlSpider
from app.adapters.greenhouse import parse_jobs
from app.adapters.lever import parse_postings
from app.main import app
from app.models import ScrapeJobView

FIXTURES = Path(__file__).parent / "fixtures"


def load_fixture(name: str) -> Any:
    return json.loads((FIXTURES / name).read_text())


def test_registry_contains_all_five_adapters() -> None:
    assert set(ADAPTERS) == {"greenhouse", "lever", "ashby", "bing", "company_crawl"}


def test_adapter_interface_conformance() -> None:
    seen_names = set()
    for key, adapter in ADAPTERS.items():
        assert isinstance(adapter, Adapter)
        assert adapter.name == key
        assert key not in seen_names
        seen_names.add(key)
        assert isinstance(adapter.params_model, type)
        assert callable(adapter.run)


def test_company_crawl_obeys_robots_txt() -> None:
    assert CompanyCrawlSpider.robots_txt_obey is True


def test_greenhouse_parse() -> None:
    items = parse_jobs(load_fixture("greenhouse.json"))
    assert len(items) == 2
    assert items[0]["external_id"] == "1234567"
    assert items[0]["title"] == "Senior Backend Engineer"
    assert items[0]["location"] == "Remote - EU"
    assert items[1]["location"] == "Berlin, Germany"
    assert all(item["url"].startswith("https://") for item in items)


def test_greenhouse_parse_rejects_bad_payload() -> None:
    with pytest.raises(AdapterError):
        parse_jobs({"unexpected": True})


def test_lever_parse() -> None:
    items = parse_postings(load_fixture("lever.json"))
    assert len(items) == 2
    assert items[0]["title"] == "Product Designer"
    assert items[0]["location"] == "New York"
    assert items[0]["department"] == "Design"
    assert items[1]["external_id"].endswith("bbbbbbbbbbbb")


def test_lever_parse_rejects_non_list() -> None:
    with pytest.raises(AdapterError):
        parse_postings({"error": "not found"})


def test_ashby_parse() -> None:
    items = parse_job_board(load_fixture("ashby.json"))
    assert len(items) == 2
    assert items[0]["title"] == "Platform Engineer"
    assert items[1]["location"] == "London, UK"


def test_ashby_parse_rejects_bad_payload() -> None:
    with pytest.raises(AdapterError):
        parse_job_board({"jobs": "nope"})


def test_bing_serp_parse() -> None:
    html = (FIXTURES / "bing_serp.html").read_text()
    items = parse_serp(html, max_results=10)
    assert len(items) == 2
    assert items[0]["title"] == "First Result Title"
    assert items[0]["url"] == "https://example.com/first"
    assert "lead generation" in items[0]["snippet"]
    assert items[1]["url"] == "https://example.org/second"


def test_bing_serp_parse_respects_max_results() -> None:
    html = (FIXTURES / "bing_serp.html").read_text()
    assert len(parse_serp(html, max_results=1)) == 1


def test_resolve_serp_url_unwraps_tracking_redirect() -> None:
    encoded = base64.urlsafe_b64encode(b"https://example.com/x").decode()
    href = f"https://www.bing.com/ck/a?!&&p=abc&u=a1{encoded}"
    assert resolve_serp_url(href) == "https://example.com/x"


def test_resolve_serp_url_passes_through_plain_and_broken() -> None:
    assert resolve_serp_url("https://example.com/direct") == "https://example.com/direct"
    broken = "https://www.bing.com/ck/a?!&&p=abc"
    assert resolve_serp_url(broken) == broken


def test_bing_serp_bold_titles_and_wrapped_urls() -> None:
    html = (FIXTURES / "bing_serp_bold.html").read_text()
    items = parse_serp(html, max_results=10)
    assert items[0]["title"] == "10 B2B SaaS Lead Generation Tools"
    assert "lead generation" in items[0]["snippet"]
    assert items[1]["url"] == "https://example.org/unwrapped"


def test_has_query_overlap_detects_decoy_results() -> None:
    real = [{"title": "10 Best Hikes in Switzerland", "snippet": "trails guide"}]
    decoy = [{"title": "CIB Egypt | Online Banking", "snippet": "credit cards"}]
    assert has_query_overlap(real, "best hiking trails in switzerland")
    assert not has_query_overlap(decoy, "best hiking trails in switzerland")
    assert has_query_overlap(decoy, "ok")


def test_unknown_adapter_returns_422() -> None:
    with TestClient(app) as client:
        response = client.post("/scrape-jobs", json={"adapter": "nope", "params": {}})
        assert response.status_code == 422
        assert "unknown adapter" in response.json()["detail"]


def test_invalid_params_return_422() -> None:
    with TestClient(app) as client:
        response = client.post("/scrape-jobs", json={"adapter": "greenhouse", "params": {}})
        assert response.status_code == 422


def test_unknown_job_returns_404() -> None:
    with TestClient(app) as client:
        response = client.get("/scrape-jobs/does-not-exist")
        assert response.status_code == 404


def test_job_view_shape() -> None:
    view = ScrapeJobView(
        jobId="abc",
        adapter="greenhouse",
        status="queued",
        results=[],
        log=[],
        createdAt="2026-09-30T00:00:00+00:00",
    )
    assert view.model_dump()["status"] == "queued"
