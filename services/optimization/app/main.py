"""HTTP API of the optimization service (FastAPI).

Endpoints:
  GET  /api/health
  GET  /api/demo/{mode}         synthetic demo dataset (no-history | with-history)
  POST /api/plan                start a planning job (202); GET /api/plan/{job_id} for progress/result
  POST /api/capacity/estimate   FTE / extra-employee estimate

Long-running queues (BullMQ), persistence and auth are not part of this service yet; see docs/IMPLEMENTATION_STATUS.md.
"""

from __future__ import annotations

import json
import threading
import traceback
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from .capacity import estimate_capacity
from .models import PlanningInput
from .service import optimize

REPO_ROOT = Path(__file__).resolve().parents[3]
SEED_DIR = REPO_ROOT / "database" / "seed"
DEMO_MODES = {"no-history": "demo-no-history.json", "with-history": "demo-with-history.json"}

app = FastAPI(title="ResourceFlow optimization service", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "solver": "ortools-cp-sat"}


@app.get("/api/demo/{mode}")
def demo(mode: str) -> dict:
    if mode not in DEMO_MODES:
        raise HTTPException(status_code=404, detail="unknown demo mode")
    path = SEED_DIR / DEMO_MODES[mode]
    if not path.exists():
        raise HTTPException(status_code=404, detail="seed file missing: run scripts/generate_seed.py")
    data = json.loads(path.read_text(encoding="utf-8"))
    # the seed carries presentation metadata; the planning contract forbids unknown keys
    for key in ("_notice", "organization", "mode"):
        data.pop(key, None)
    return data


_POOL = ThreadPoolExecutor(max_workers=1, thread_name_prefix="planner")  # one solve at a time (CPU bound)
_JOBS: dict[str, dict] = {}
_LOCK = threading.Lock()


def _run_job(job_id: str, payload: PlanningInput) -> None:
    def progress(stage: str) -> None:
        with _LOCK:
            _JOBS[job_id]["stage"] = stage

    with _LOCK:
        _JOBS[job_id].update(state="RUNNING", stage="Старт")
    try:
        result = optimize(payload, progress)
        with _LOCK:
            _JOBS[job_id].update(state="DONE", stage="Готово", result=result)
    except Exception as exc:  # surfaced to the client, never swallowed
        with _LOCK:
            _JOBS[job_id].update(state="FAILED", stage="Ошибка", error=f"{type(exc).__name__}: {exc}",
                                 trace=traceback.format_exc(limit=5))


@app.post("/api/plan", status_code=202)
def plan(payload: PlanningInput) -> dict:
    """Starts a planning job. Poll GET /api/plan/{job_id} for progress and the result."""
    job_id = uuid.uuid4().hex
    with _LOCK:
        _JOBS[job_id] = {"id": job_id, "state": "QUEUED", "stage": "В очереди"}
    _POOL.submit(_run_job, job_id, payload)
    return {"job_id": job_id, "state": "QUEUED"}


@app.get("/api/plan/{job_id}")
def plan_status(job_id: str) -> dict:
    with _LOCK:
        job = _JOBS.get(job_id)
        if job is None:
            raise HTTPException(status_code=404, detail="unknown job")
        return dict(job)


@app.post("/api/capacity/estimate")
def capacity(payload: PlanningInput) -> dict:
    return estimate_capacity(payload)
