from abc import ABC, abstractmethod
from collections.abc import Callable
from typing import Any

from pydantic import BaseModel, ValidationError

LogFn = Callable[[str, str], None]


class AdapterError(Exception):
    pass


class Adapter(ABC):
    name: str
    params_model: type[BaseModel]

    @abstractmethod
    async def run(self, params: BaseModel, log: LogFn) -> list[dict[str, Any]]: ...


def validate_params(adapter: Adapter, raw: dict[str, Any]) -> BaseModel:
    try:
        return adapter.params_model.model_validate(raw)
    except ValidationError as err:
        raise AdapterError(f"invalid params for {adapter.name}: {err.errors()[0]['msg']}") from err
