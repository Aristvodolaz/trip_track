"""Property-based tests (Hypothesis) for the mathematical invariants.

Invariants checked on random small instances:
  * every returned assignment passes the independent validator (no hard-constraint violation);
  * P50 <= P80 <= P90 for every task and for the backlog;
  * need_slots is monotone in hours and inverse-monotone in focus;
  * the available mask never exceeds the working mask (no time is created);
  * evaluate() is non-negative and the heuristic plan never overlaps itself.
"""

import numpy as np
from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

from app.calendar_model import build_availability, need_slots
from app.heuristic import run_heuristic
from app.models import PlanningInput, Strategy
from app.objective import evaluate, resolve_weights
from app.problem import prepare
from app.service import optimize
from app.validator import validate_schedule

START = "2026-12-14"


@st.composite
def instances(draw):
    n_emp = draw(st.integers(1, 3))
    n_task = draw(st.integers(1, 5))
    employees = []
    for i in range(n_emp):
        emp = {"id": f"E{i}", "focus_factor": draw(st.sampled_from([0.6, 0.8, 1.0]))}
        if draw(st.booleans()):
            emp["work_end_minute"] = draw(st.sampled_from([13, 15, 18])) * 60
        if draw(st.booleans()):
            emp["meetings"] = [{"weekdays": [0, 1, 2, 3, 4], "start_minute": 600, "duration_minutes": 60}]
        employees.append(emp)
    tasks = []
    for j in range(n_task):
        t = {"id": f"T{j}", "remaining_hours": draw(st.sampled_from([1, 2, 4, 6, 10])),
             "priority": draw(st.sampled_from(["CRITICAL", "HIGH", "MEDIUM", "LOW"])),
             "business_value": draw(st.integers(1, 10))}
        if j > 0 and draw(st.booleans()):
            t["depends_on"] = [f"T{draw(st.integers(0, j - 1))}"]
        if draw(st.booleans()):
            t["deadline"] = draw(st.sampled_from(["2026-12-16", "2026-12-22", "2026-12-30"]))
            t["deadline_type"] = draw(st.sampled_from(["HARD", "SOFT", "INTERNAL_SLA"]))
        tasks.append(t)
    return {
        "settings": {"horizon_start": START, "horizon_days": 14, "time_limit_seconds": 5, "workers": 2,
                     "simulation_runs": 100, "strategy": draw(st.sampled_from([s.value for s in Strategy]))},
        "employees": employees,
        "tasks": tasks,
    }


@settings(max_examples=25, deadline=None, suppress_health_check=[HealthCheck.too_slow])
@given(instances())
def test_every_returned_plan_passes_independent_validator(payload):
    result = optimize(PlanningInput.model_validate(payload))
    if result["status"] in ("EMPTY", "NO_RESOURCES", "INVALID_INPUT"):
        return
    assert result["validation"]["valid"], result["validation"]["violations"]
    for f in result["forecast"]["tasks"].values():
        assert f["p50_finish"] <= f["p80_finish"] <= f["p90_finish"]
    b = result["forecast"]["backlog"]
    assert b["p50_finish"] <= b["p80_finish"] <= b["p90_finish"]


@settings(max_examples=40, deadline=None)
@given(st.floats(0.0, 80.0, allow_nan=False), st.floats(0.1, 1.0, allow_nan=False))
def test_need_slots_monotone(hours, focus):
    assert need_slots(hours, focus) <= need_slots(hours + 0.5, focus)
    assert need_slots(hours, focus) >= need_slots(hours, min(1.0, focus + 0.1)) or hours == 0


@settings(max_examples=25, deadline=None)
@given(st.integers(1, 3), st.integers(0, 2))
def test_availability_never_exceeds_working_time(n_meet, shift_k):
    from app.models import Meeting, PlanningSettings
    from datetime import date

    emp_kwargs = {"id": "E", "utc_offset_minutes": 30 * shift_k,
                  "meetings": [Meeting(weekdays=[0, 1], start_minute=600 + 30 * k, duration_minutes=60)
                               for k in range(n_meet)]}
    from app.models import Employee
    emp = Employee(**emp_kwargs)
    s = PlanningSettings(horizon_start=date(2026, 12, 14), horizon_days=7)
    avail, b = build_availability(emp, s, 7)
    assert b.available_hours <= b.scheduled_hours + 1e-9
    assert b.capacity_hours <= b.available_hours + 1e-9


@settings(max_examples=20, deadline=None, suppress_health_check=[HealthCheck.too_slow])
@given(instances())
def test_heuristic_never_overlaps_and_objective_nonnegative(payload):
    prob = prepare(PlanningInput.model_validate(payload))
    res = run_heuristic(prob, Strategy.BALANCED)
    seen = set()
    for eid, slots in res.schedule.values():
        for t in slots:
            assert (eid, t) not in seen
            seen.add((eid, t))
    w = resolve_weights(Strategy.BALANCED, None)
    val = evaluate(prob, dict(res.schedule), w)
    assert val["total"] >= 0
    assert all(0 <= v for v in val["components"].values())
    # the heuristic may defer tasks, but whatever it places must not break hard constraints
    codes = {v["code"] for v in validate_schedule(prob, res.schedule, relaxed=False)["violations"]}
    assert not codes & {"OVERLAP", "UNAVAILABLE", "PRECEDENCE", "EFFORT_MISMATCH", "DEADLINE_MISSED"}
