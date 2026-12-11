"""Independent constraint validator.

Every schedule that is returned to a user (CP-SAT, heuristic or relaxed) is checked
here. The validator does not use solver variables or heuristic internals. It rebuilds
availability from the raw calendar and re-derives slot counts from the effective hours.
Shared inputs are the calendar builder and effective hours, both covered by their own tests.
"""

from __future__ import annotations

from .calendar_model import build_availability, need_slots
from .models import PlanningMode
from .problem import Problem


def validate_schedule(prob: Problem, schedule: dict[str, tuple[str, list[int]]], *, relaxed: bool) -> dict:
    violations: list[dict] = []
    deadline_relaxed: list[str] = []
    unscheduled = [k for k in prob.decision_ids if k not in schedule]
    avail_raw = {
        e.id: build_availability(e, prob.settings, prob.n_days)[0] for e in prob.employees.values()
    }
    occupied: dict[tuple[str, int], str] = {}
    checked = 0

    def fail(code: str, tid: str, message: str) -> None:
        violations.append({"code": code, "task_id": tid, "message": message})

    for tid, (eid, slots) in schedule.items():
        checked += 1
        task = prob.tasks.get(tid)
        if task is None:
            fail("UNKNOWN_TASK", tid, "Назначение для неизвестной задачи")
            continue
        if eid not in prob.employees:
            fail("UNKNOWN_EMPLOYEE", tid, f"Исполнитель {eid} не найден")
            continue
        emp = prob.employees[eid]
        if not slots:
            fail("EMPTY_SLOTS", tid, "Назначение без слотов")
            continue
        if list(slots) != sorted(set(slots)) or slots[0] < 0 or slots[-1] >= prob.H:
            fail("BAD_SLOTS", tid, "Слоты должны быть уникальны, отсортированы и лежать в горизонте")
            continue
        for t in slots:
            if not avail_raw[eid][t]:
                fail("UNAVAILABLE", tid, f"Исполнитель {eid} недоступен в слоте {t}")
            if (eid, t) in occupied:
                fail("OVERLAP", tid, f"Пересечение с задачей {occupied[eid, t]} у {eid} в слоте {t}")
            occupied[eid, t] = tid
        expected = need_slots(prob.hours[tid], emp.focus_factor)
        if len(slots) != expected:
            fail("EFFORT_MISMATCH", tid, f"Слотов {len(slots)}, требуется {expected}")
        if tid in prob.fixed:
            if tuple(slots) != prob.fixed[tid].slots:
                fail("FIXED_MOVED", tid, "Зафиксированная задача перемещена")
            continue
        if prob.settings.mode == PlanningMode.SPECIALIZED:
            if any(emp.skills.get(sk, 0) < lvl for sk, lvl in task.required_skills.items()):
                fail("SKILL_MISMATCH", tid, f"{eid} не имеет требуемых компетенций")
        if slots[0] < prob.earliest.get(tid, 0):
            fail("BEFORE_EARLIEST_START", tid, "Старт раньше разрешённой даты")
        dl = prob.deadline_slot.get(tid)
        if dl is not None and slots[-1] + 1 > dl:
            if prob.hard.get(tid) and not relaxed:
                fail("DEADLINE_MISSED", tid, "Жёсткий дедлайн нарушен")
            elif prob.hard.get(tid):
                deadline_relaxed.append(tid)

    for tid, (eid, slots) in schedule.items():
        if tid not in prob.tasks:
            continue
        for d in prob.deps.get(tid, []):
            if d not in schedule:
                fail("DEPENDENCY_UNSCHEDULED", tid, f"Зависимость {d} не назначена")
                continue
            if schedule[d][1][-1] + 1 > slots[0]:
                fail("PRECEDENCE", tid, f"Старт раньше завершения зависимости {d}")

    return {
        "valid": not violations,
        "checked": checked,
        "violations": violations,
        "unscheduled": unscheduled,
        "deadline_relaxed": sorted(deadline_relaxed),
    }
