from app.adapters.ashby import AshbyAdapter
from app.adapters.base import Adapter, AdapterError, LogFn, validate_params
from app.adapters.bing_search import BingSearchAdapter
from app.adapters.company_crawl import CompanyCrawlAdapter
from app.adapters.greenhouse import GreenhouseAdapter
from app.adapters.lever import LeverAdapter

ADAPTERS: dict[str, Adapter] = {}
for _adapter in (
    GreenhouseAdapter(),
    LeverAdapter(),
    AshbyAdapter(),
    BingSearchAdapter(),
    CompanyCrawlAdapter(),
):
    ADAPTERS[_adapter.name] = _adapter

__all__ = ["ADAPTERS", "Adapter", "AdapterError", "LogFn", "validate_params"]
