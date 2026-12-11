"""Capacity planning: how many extra employees would make the backlog fit.

Two numbers are reported and labelled by method:
  * capacity-based FTE estimate: demand hours vs. team capacity hours in the horizon
    (a lower bound that ignores dependencies and task granularity);
  * scheduling-based estimate: extra virtual employees (clones of the median employee's
    calendar) are added until the greedy heuristic meets every deadline. The heuristic
    is an upper bound on what CP-SAT could achieve with the same team.
"""

from __future__ import annotations

import dataclasses
import math
from statistics import median

from .calendar_model import build_availability, slot_datetime
from .heuristic import run_heuristic
from .models import PlanningInput, Strategy
from .problem import CycleError, prepare, topological_order


def _scenario(prob) -> dict:
    """Heuristic run for one team size.

    Hard deadlines are enforced first (plan must respect them). To explain *why* a team is still too
    small, the same run is repeated with hard deadlines as penalties and the missed deadlines are counted.
    """
    strict = run_heuristic(prob, Strategy.EDD)
    soft_prob = dataclasses.replace(prob, hard={k: False for k in prob.hard})
    lenient = run_heuristic(soft_prob, Strategy.EDD)
    missed = [
        tid for tid, (_, slots) in lenient.schedule.items()
        if prob.hard.get(tid) and prob.deadline_slot.get(tid) is not None and slots[-1] + 1 > prob.deadline_slot[tid]
    ]
    end = max((slots[-1] + 1 for _, slots in lenient.schedule.values()), default=0)
    return {
        "all_tasks_scheduled": not strict.unscheduled and not lenient.unscheduled,
        "unscheduled_strict": len(strict.unscheduled),
        "hard_deadlines_missed": len(missed),
        "missed_task_ids": sorted(missed)[:10],
        "finish_slot": end,
    }


def estimate_capacity(inp: PlanningInput, max_extra: int = 20) -> dict:
    if not inp.employees:
        return {"status": "NO_RESOURCES", "message": "Сотрудники отсутствуют: расчёт мощности невозможен"}
    if not inp.tasks:
        return {"status": "EMPTY", "message": "Бэклог пуст"}
    try:
        prob = prepare(inp)
    except CycleError as exc:
        return {"status": "INVALID_INPUT", "message": str(exc)}

    cap_by_emp = {}
    for e in inp.employees:
        _, b = build_availability(e, inp.settings, inp.settings.horizon_days)
        cap_by_emp[e.id] = b.capacity_hours
    team_capacity = sum(cap_by_emp.values())
    demand = sum(prob.hours.values())
    avg_cap = team_capacity / len(inp.employees)
    deficit = max(0.0, demand - team_capacity)
    fte_capacity_based = None if avg_cap <= 0 else math.ceil(deficit / avg_cap)

    template = sorted(inp.employees, key=lambda e: cap_by_emp[e.id])[len(inp.employees) // 2]
    scenarios = []
    needed = None
    for extra in range(0, max_extra + 1):
        virtual = [
            template.model_copy(update={"id": f"VIRT-{i + 1:02d}", "name": f"Виртуальный сотрудник {i + 1}",
                                        "meetings": [], "absences": []})
            for i in range(extra)
        ]
        inp2 = inp.model_copy(update={"employees": list(inp.employees) + virtual})
        p2 = prepare(inp2)
        sc = _scenario(p2)
        finish = None
        if sc["all_tasks_scheduled"]:
            finish = slot_datetime(inp.settings.horizon_start, sc["finish_slot"]).isoformat()
        fits = sc["all_tasks_scheduled"] and sc["hard_deadlines_missed"] == 0
        scenarios.append({"extra_employees": extra, "all_tasks_scheduled": sc["all_tasks_scheduled"],
                          "hard_deadlines_missed": sc["hard_deadlines_missed"],
                          "missed_task_ids": sc["missed_task_ids"], "all_deadlines_met": fits,
                          "finish": finish})
        if fits:
            needed = extra
            break

    return {
        "status": "OK",
        "method": {
            "capacity_based": "нижняя оценка: спрос против ёмкости календаря (без зависимостей)",
            "scheduling_based": "верхняя оценка: эвристика с виртуальными сотрудниками (календарь медианного сотрудника)",
        },
        "team_size": len(inp.employees),
        "team_capacity_hours": round(team_capacity, 2),
        "demand_hours": round(demand, 2),
        "deficit_hours": round(deficit, 2),
        "fte_extra_capacity_based": fte_capacity_based,
        "extra_employees_scheduling_based": needed,
        "scenarios": scenarios,
        "critical_path_hours": round(_critical_path_hours(prob), 2),
        "median_employee_capacity_hours": round(float(median(cap_by_emp.values())), 2),
    }


def _critical_path_hours(prob) -> float:
    order = topological_order(list(prob.tasks), prob.deps)
    dependents = prob.dependents()
    tail: dict[str, float] = {}
    for tid in reversed(order):
        tail[tid] = prob.hours[tid] + max((tail[c] for c in dependents.get(tid, [])), default=0.0)
    return max(tail.values()) if tail else 0.0
