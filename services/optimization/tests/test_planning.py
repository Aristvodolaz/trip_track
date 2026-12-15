"""Scenario tests for the planning pipeline (mandatory scenarios from the spec, section 23)."""

from datetime import date

import pytest

from app.models import PlanningInput
from app.service import optimize
from app.validator import validate_schedule
from app.problem import prepare

START = "2026-12-14"


def inp(employees=None, tasks=None, **settings) -> PlanningInput:
    base = {"horizon_start": START, "horizon_days": 14, "time_limit_seconds": 10, "workers": 4,
            "simulation_runs": 200}
    base.update(settings)
    return PlanningInput.model_validate({"settings": base, "employees": employees or [], "tasks": tasks or []})


def emps(n: int, **kw) -> list[dict]:
    return [{"id": f"E{i}", "name": f"Аналитик {i}", "skills": {"SQL": 3}, **kw} for i in range(1, n + 1)]


def task(tid: str, hours: float, **kw) -> dict:
    return {"id": tid, "title": tid, "remaining_hours": hours, **kw}


def assert_valid(result: dict) -> None:
    assert result["validation"]["valid"], result["validation"]["violations"]


def test_empty_backlog_is_reported_not_faked():  # scenario 13
    r = optimize(inp(emps(2), []))
    assert r["status"] == "EMPTY" and r["assignments"] == []


def test_no_employees_is_reported():  # scenario 14
    r = optimize(inp([], [task("T1", 4)]))
    assert r["status"] == "NO_RESOURCES" and r["assignments"] == []


def test_cycle_is_rejected_with_members():  # scenario 6
    tasks = [task("A", 4, depends_on=["B"]), task("B", 4, depends_on=["A"])]
    r = optimize(inp(emps(2), tasks))
    assert r["status"] == "INVALID_INPUT"
    assert r["conflicts"][0]["code"] == "DEPENDENCY_CYCLE"
    assert set(r["conflicts"][0]["task_ids"]) == {"A", "B"}


def test_precedence_respected_and_optimal_on_small_instance():
    tasks = [task("T1", 4), task("T2", 4, depends_on=["T1"]), task("T3", 2)]
    r = optimize(inp(emps(2), tasks))
    assert r["status"] in ("OPTIMAL", "FEASIBLE")
    assert_valid(r)
    by = {a["task_id"]: a for a in r["assignments"]}
    assert by["T2"]["start"] >= by["T1"]["finish"]


def test_hard_deadline_met_when_feasible():
    tasks = [task("T1", 4, deadline="2026-12-16", deadline_type="HARD")]
    r = optimize(inp(emps(1), tasks))
    assert r["status"] in ("OPTIMAL", "FEASIBLE") and not r["relaxed"]
    assert_valid(r)


def test_impossible_hard_deadline_is_reported_and_relaxed_plan_is_flagged():  # scenario 5
    # 40 hours cannot be delivered by one employee before the deadline on 14-16 Dec
    tasks = [task("T1", 40, deadline="2026-12-15", deadline_type="HARD")]
    r = optimize(inp(emps(1), tasks))
    assert r["status"] in ("INFEASIBLE", "FEASIBLE")
    codes = {c["code"] for c in r["conflicts"]}
    assert codes & {"HARD_DEADLINE_UNREACHABLE", "HARD_DEADLINE_RELAXED", "CAPACITY_OR_HORIZON_INFEASIBLE"}
    if r["relaxed"]:
        assert r["validation"]["deadline_relaxed"] == ["T1"]
    assert r["is_proven_optimal"] is False


def test_missing_skill_is_reported_in_specialized_mode():  # scenario 7
    tasks = [task("T1", 4, required_skills={"BPMN": 2})]
    r = optimize(inp(emps(2), tasks, mode="SPECIALIZED"))
    assert r["status"] == "INFEASIBLE"
    assert any(c["code"] == "NO_SKILLED_EMPLOYEE" for c in r["conflicts"])
    assert r["unscheduled"] == ["T1"]


def test_all_employees_absent_is_no_capacity():  # scenario 3/14 variant: employees away for the horizon
    absent = [{"id": "E1", "absences": [{"start": "2026-12-14", "end": "2026-12-27"}]}]
    r = optimize(inp(absent, [task("T1", 4)]))
    assert r["status"] == "INFEASIBLE"
    assert any(c["code"] == "NO_CAPACITY" for c in r["conflicts"])


def test_part_time_employee_gets_less_capacity():  # scenario 8
    full = {"id": "F", "focus_factor": 0.8}
    part = {"id": "P", "focus_factor": 0.8, "work_end_minute": 13 * 60}
    prob = prepare(inp([full, part], [task("T1", 8)]))
    assert prob.avail["P"].sum() < prob.avail["F"].sum()


def test_fixed_task_is_not_moved():  # scenario 11
    fixed = task("F1", 4, fixed={"employee_id": "E1", "start": "2026-12-15T10:00:00"})
    r = optimize(inp(emps(2), [fixed, task("T2", 4)]))
    assert_valid(r)
    by = {a["task_id"]: a for a in r["assignments"]}
    assert by["F1"]["employee_id"] == "E1"
    assert by["F1"]["start"] == "2026-12-15T10:00:00"
    assert by["F1"]["fixed"] is True


def test_missing_estimate_is_flagged_not_hidden():  # scenario 12
    r = optimize(inp(emps(2), [task("T1", 4), {"id": "T2", "title": "no estimate"}]))
    assert any(w["code"] == "NO_ESTIMATE" and w["task_id"] == "T2" for w in r["warnings"])
    assert_valid(r)


def test_zero_remaining_hours_is_closed_without_slots():
    r = optimize(inp(emps(1), [task("T1", 0), task("T2", 2)]))
    assert any(w["code"] == "ZERO_REMAINING" for w in r["warnings"])
    assert all(a["task_id"] != "T1" for a in r["assignments"])


def test_task_longer_than_one_day_crosses_weekend():  # scenario 19
    tasks = [task("LONG", 30, earliest_start="2026-12-18")]  # Friday start, 30 h
    r = optimize(inp(emps(1), tasks))
    assert_valid(r)
    a = r["assignments"][0]
    assert a["start"].startswith("2026-12-18") and a["finish"] >= "2026-12-21"


def test_same_priority_all_tasks_are_handled():  # scenario 15
    tasks = [task(f"T{i}", 4, priority="MEDIUM") for i in range(6)]
    r = optimize(inp(emps(3), tasks))
    assert_valid(r)
    assert len(r["assignments"]) == 6


def test_frozen_plan_is_not_changed_by_recalculation():  # scenario 17
    planned = task("P1", 4, planned={"employee_id": "E2", "start": "2026-12-14T09:00:00"})
    r = optimize(inp(emps(2), [planned, task("T2", 4)], freeze_until="2026-12-15"))
    by = {a["task_id"]: a for a in r["assignments"]}
    assert by["P1"]["employee_id"] == "E2" and by["P1"]["fixed"]


def test_forecast_quantiles_are_ordered_and_reproducible():  # scenario 22/23
    from app.forecast import run_forecast
    from app.problem import prepare

    tasks = [task(f"T{i}", 4 + i, deadline="2026-12-30", deadline_type="SOFT") for i in range(5)]
    base = inp(emps(2), tasks, simulation_runs=300, seed=7)
    plan = optimize(base)
    assert_valid(plan)
    # the forecast is reproducible for a fixed plan and seed (CP-SAT with several workers is not deterministic)
    prob = prepare(base)
    fixed_plan = {a["task_id"]: (a["employee_id"], _slots_from_plan(prob, a)) for a in plan["assignments"]}
    f1 = run_forecast(prob, base, fixed_plan)
    f2 = run_forecast(prob, base, fixed_plan)
    for tid, f in f1["tasks"].items():
        assert f["p50_finish"] <= f["p80_finish"] <= f["p90_finish"]
        assert f["deadline_probability"] is None or 0 <= f["deadline_probability"] <= 1
    assert f1["tasks"] == f2["tasks"]
    assert f1["confidence"] == "LOW"  # no history, cold start
    assert len(f1["tasks"]) == len(plan["assignments"]) == 5  # every planned task is forecast


def _slots_from_plan(prob, a):
    from app.calendar_model import datetime_slot
    from datetime import datetime

    start = datetime_slot(prob.settings.horizon_start, datetime.fromisoformat(a["start"]))
    finish = datetime_slot(prob.settings.horizon_start, datetime.fromisoformat(a["finish"]))
    eid = a["employee_id"]
    return [t for t in range(start, finish) if prob.avail[eid][t]][: a["slots"]]


def test_validator_detects_overlap_and_unavailability():
    p = inp(emps(1), [task("T1", 2), task("T2", 2)])
    pb = prepare(p)
    bad = {"T1": ("E1", [0, 1]), "T2": ("E1", [1, 2])}
    v = validate_schedule(pb, bad, relaxed=False)
    assert not v["valid"]
    assert {x["code"] for x in v["violations"]} & {"OVERLAP", "UNAVAILABLE"}


def test_timeout_still_returns_a_feasible_plan():  # scenario 24
    tasks = [task(f"T{i}", 6 + (i % 4) * 2) for i in range(30)]
    r = optimize(inp(emps(8), tasks, time_limit_seconds=0.05, workers=1))
    assert r["status"] in ("OPTIMAL", "FEASIBLE", "UNKNOWN", "INFEASIBLE")
    assert r["solver"]["time_limit_s"] == 0.05
    assert_valid(r)


@pytest.mark.parametrize("n_emp,n_task", [(1, 1), (3, 4)])
def test_small_instances_never_produce_invalid_plans(n_emp, n_task):
    tasks = [task(f"T{i}", 2 + i) for i in range(n_task)]
    r = optimize(inp(emps(n_emp), tasks))
    assert_valid(r)


def test_date_type_is_used_for_deadline_slot_computation():
    p = inp(emps(1), [task("T1", 2, deadline="2026-12-14", deadline_type="SOFT")])
    prob = prepare(p)
    assert prob.deadline_slot["T1"] == 48  # end of the deadline day (exclusive)
    assert isinstance(p.settings.horizon_start, date)


def test_dependency_chain_makes_hard_deadline_unreachable_and_is_reported():
    # B needs 40 h (about 50 h of calendar time) and A depends on B; A's hard deadline is two days after start
    tasks = [task("B", 40), task("A", 2, depends_on=["B"], deadline="2026-12-16", deadline_type="HARD")]
    r = optimize(inp(emps(3), tasks))
    assert r["status"] == "INFEASIBLE"
    codes = {c["code"] for c in r["conflicts"]}
    assert "HARD_DEADLINE_UNREACHABLE" in codes
    unreachable = next(c for c in r["conflicts"] if c["code"] == "HARD_DEADLINE_UNREACHABLE")
    assert unreachable["task_id"] == "A"
    assert unreachable["deadline"].startswith("2026-12-16T23:30")


def test_pinned_task_goes_only_to_its_employee():  # manual claim by an employee
    # E2 has no capacity constraint difference; the task must still land on E2 even though E1 is free.
    r = optimize(inp(emps(2), [task("T1", 4, pinned_employee="E2")]))
    assert_valid(r)
    assert [a["employee_id"] for a in r["assignments"]] == ["E2"]


def test_pinned_task_without_available_employee_is_a_conflict():
    r = optimize(inp(emps(2), [task("T1", 4, pinned_employee="NOBODY")]))
    assert any(c["code"] == "PINNED_UNAVAILABLE" for c in r["conflicts"])
    assert r["assignments"] == []
