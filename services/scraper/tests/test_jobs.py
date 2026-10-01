import asyncio

import pytest
from pydantic import BaseModel

from app.adapters.base import Adapter, AdapterError, LogFn
from app.jobs import TRANSITIONS, Job, JobStore


class OkParams(BaseModel):
    value: str = "x"


class OkAdapter(Adapter):
    name = "ok"
    params_model = OkParams

    async def run(self, params: BaseModel, log: LogFn) -> list[dict]:
        log("info", "working")
        return [{"external_id": "1"}]


class FailingAdapter(Adapter):
    name = "failing"
    params_model = OkParams

    async def run(self, params: BaseModel, log: LogFn) -> list[dict]:
        raise AdapterError("boom")


def make_store() -> JobStore:
    return JobStore(adapters={"ok": OkAdapter(), "failing": FailingAdapter()}, workers=1)


async def wait_terminal(store: JobStore, job_id: str, timeout: float = 2.0) -> Job:
    for _ in range(int(timeout / 0.01)):
        job = store.get(job_id)
        assert job is not None
        if job.status in ("done", "failed"):
            return job
        await asyncio.sleep(0.01)
    raise AssertionError(f"job {job_id} never reached terminal state")


async def test_job_lifecycle_success() -> None:
    store = make_store()
    await store.start()
    try:
        job = store.create("ok", {})
        assert job.status == "queued"
        job = await wait_terminal(store, job.id)
        assert job.status == "done"
        assert job.results == [{"external_id": "1"}]
        assert job.error is None
        assert any(entry["level"] == "info" for entry in job.log)
    finally:
        await store.stop()


async def test_job_lifecycle_failure() -> None:
    store = make_store()
    await store.start()
    try:
        job = store.create("failing", {})
        job = await wait_terminal(store, job.id)
        assert job.status == "failed"
        assert job.error == "boom"
        assert any(entry["level"] == "error" for entry in job.log)
    finally:
        await store.stop()


def test_unknown_adapter_rejected_at_create() -> None:
    store = make_store()
    with pytest.raises(KeyError):
        store.create("ghost", {})


def test_invalid_params_rejected_at_create() -> None:
    store = make_store()
    with pytest.raises(AdapterError):
        store.create("ok", {"value": 123})


def test_state_machine_table() -> None:
    assert TRANSITIONS["queued"] == {"running"}
    assert TRANSITIONS["running"] == {"done", "failed"}
    assert TRANSITIONS["done"] == set()
    assert TRANSITIONS["failed"] == set()


def test_transition_guard_rejects_invalid() -> None:
    store = JobStore(adapters={}, workers=1)
    job = Job(id="y", adapter="ok", params={})
    store._jobs[job.id] = job
    with pytest.raises(RuntimeError):
        store._transition(job, "done")
    store._transition(job, "running")
    store._transition(job, "failed")
    with pytest.raises(RuntimeError):
        store._transition(job, "running")
