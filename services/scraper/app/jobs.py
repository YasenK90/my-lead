import asyncio
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from app.adapters import ADAPTERS, Adapter
from app.adapters.base import validate_params

LogFn = Callable[[str, str], None]

TRANSITIONS: dict[str, set[str]] = {
    "queued": {"running"},
    "running": {"done", "failed"},
    "done": set(),
    "failed": set(),
}


def _now() -> str:
    return datetime.now(UTC).isoformat()


@dataclass
class Job:
    id: str
    adapter: str
    params: dict[str, Any]
    status: str = "queued"
    results: list[dict[str, Any]] = field(default_factory=list)
    log: list[dict[str, str]] = field(default_factory=list)
    error: str | None = None
    created_at: str = field(default_factory=_now)


class JobStore:
    def __init__(self, adapters: dict[str, Adapter] | None = None, workers: int = 4) -> None:
        self.adapters = adapters if adapters is not None else ADAPTERS
        self._jobs: dict[str, Job] = {}
        self._queue: asyncio.Queue[str] = asyncio.Queue()
        self._workers = workers
        self._tasks: list[asyncio.Task[None]] = []

    async def start(self) -> None:
        self._tasks = [asyncio.create_task(self._worker()) for _ in range(self._workers)]

    async def stop(self) -> None:
        for task in self._tasks:
            task.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks.clear()

    def create(self, adapter: str, params: dict[str, Any]) -> Job:
        if adapter not in self.adapters:
            raise KeyError(adapter)
        validate_params(self.adapters[adapter], params)
        job = Job(id=uuid.uuid4().hex, adapter=adapter, params=params)
        self._jobs[job.id] = job
        self._queue.put_nowait(job.id)
        return job

    def get(self, job_id: str) -> Job | None:
        return self._jobs.get(job_id)

    def _transition(self, job: Job, new_status: str) -> None:
        if new_status not in TRANSITIONS[job.status]:
            raise RuntimeError(f"invalid transition {job.status} -> {new_status}")
        job.status = new_status

    async def _worker(self) -> None:
        while True:
            job_id = await self._queue.get()
            job = self._jobs[job_id]
            self._transition(job, "running")
            job.log.append({"ts": _now(), "level": "info", "msg": f"running adapter {job.adapter}"})
            try:
                adapter = self.adapters[job.adapter]
                parsed = validate_params(adapter, job.params)

                def log(level: str, msg: str, job: Job = job) -> None:
                    job.log.append({"ts": _now(), "level": level, "msg": msg})

                job.results = await adapter.run(parsed, log)
                done_msg = f"done: {len(job.results)} results"
                job.log.append({"ts": _now(), "level": "info", "msg": done_msg})
                self._transition(job, "done")
            except Exception as err:
                job.error = str(err)
                job.log.append({"ts": _now(), "level": "error", "msg": str(err)})
                if job.status == "running":
                    self._transition(job, "failed")
