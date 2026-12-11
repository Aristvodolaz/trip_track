import time

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

PAYLOAD = {
    "settings": {"horizon_start": "2026-12-14", "horizon_days": 7, "time_limit_seconds": 5, "workers": 2},
    "employees": [{"id": "E1", "skills": {"SQL": 3}}],
    "tasks": [{"id": "T1", "remaining_hours": 4}],
}


def wait_job(job_id: str, timeout: float = 60) -> dict:
    deadline = time.time() + timeout
    while time.time() < deadline:
        body = client.get(f"/api/plan/{job_id}").json()
        if body["state"] in ("DONE", "FAILED"):
            return body
        time.sleep(0.1)
    raise AssertionError("job did not finish in time")


def test_health():
    assert client.get("/api/health").json()["status"] == "ok"


def test_demo_modes_are_synthetic_and_complete():
    for mode in ("no-history", "with-history"):
        body = client.get(f"/api/demo/{mode}").json()
        assert body["synthetic"] is True
        assert len(body["employees"]) == 13
        assert len(body["tasks"]) == 50
    assert client.get("/api/demo/with-history").json()["history"]
    assert client.get("/api/demo/no-history").json()["history"] == []


def test_unknown_demo_mode_is_404():
    assert client.get("/api/demo/nope").status_code == 404


def test_plan_job_lifecycle_returns_validated_result():
    r = client.post("/api/plan", json=PAYLOAD)
    assert r.status_code == 202
    job = wait_job(r.json()["job_id"])
    assert job["state"] == "DONE"
    assert job["result"]["validation"]["valid"] is True
    assert job["result"]["assignments"][0]["task_id"] == "T1"


def test_invalid_payload_is_rejected_by_schema():
    bad = {"settings": {"horizon_start": "2026-12-14", "unknown_field": 1}}
    assert client.post("/api/plan", json=bad).status_code == 422


def test_unknown_job_is_404():
    assert client.get("/api/plan/does-not-exist").status_code == 404


def test_capacity_endpoint_returns_method_labels():
    r = client.post("/api/capacity/estimate", json=PAYLOAD)
    body = r.json()
    assert r.status_code == 200
    assert body["status"] == "OK"
    assert "capacity_based" in body["method"]


def test_demo_payload_is_a_valid_planning_input():
    from app.models import PlanningInput

    for mode in ("no-history", "with-history"):
        PlanningInput.model_validate(client.get(f"/api/demo/{mode}").json())
