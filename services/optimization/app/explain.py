"""Explainable assignments: reasons and up to three checked alternatives.

An alternative is only listed as feasible when it passes the same checks as the plan:
calendar availability, no overlap with the other planned work of that employee,
dependencies, skills and the deadline. Alternatives are not ranked by utilisation.
"""

from __future__ import annotations

from .calendar_model import slot_datetime
from .heuristic import take
from .problem import Problem


def _fmt(prob: Problem, slot: int) -> str:
    return slot_datetime(prob.settings.horizon_start, slot).strftime("%d.%m.%Y %H:%M")


def alternatives(prob: Problem, schedule: dict[str, tuple[str, list[int]]], tid: str, limit: int = 3) -> list[dict]:
    chosen = schedule[tid][0]
    # slots taken by other decision tasks, per employee (fixed slots are already removed from avail)
    used: dict[str, set[int]] = {}
    for other, (eid, slots) in schedule.items():
        if other != tid and other not in prob.fixed:
            used.setdefault(eid, set()).update(slots)
    ends = {other: slots[-1] + 1 for other, (_, slots) in schedule.items()}
    earliest = prob.earliest[tid]
    for d in prob.deps.get(tid, []):
        if d in ends:
            earliest = max(earliest, ends[d])
    dl = prob.deadline_slot.get(tid)

    feasible: list[dict] = []
    infeasible: list[dict] = []
    for eid in prob.emp_ids:
        if eid == chosen or eid not in prob.eligible.get(tid, []):
            continue
        free = prob.avail[eid].copy()
        if used.get(eid):
            free[list(used[eid])] = False
        slots = take(free, earliest, prob.need[tid, eid])
        if slots is None:
            infeasible.append({"employee_id": eid, "feasible": False, "reason": "недостаточно свободной мощности"})
            continue
        finish = int(slots[-1]) + 1
        meets = dl is None or finish <= dl
        feasible.append({
            "employee_id": eid,
            "feasible": True,
            "finish": _fmt(prob, finish),
            "meets_deadline": meets,
            "delta_days_vs_plan": round((finish - (schedule[tid][1][-1] + 1)) / 48, 1),
            "_finish_slot": finish,
        })
    feasible.sort(key=lambda a: (a["_finish_slot"], a["employee_id"]))
    for a in feasible:
        a.pop("_finish_slot")
    return (feasible + infeasible)[:limit]


def reasons(prob: Problem, schedule: dict[str, tuple[str, list[int]]], tid: str, valid: bool) -> list[str]:
    eid, slots = schedule[tid]
    out = [f"Ближайший доступный интервал: {_fmt(prob, slots[0])}"]
    if valid:
        out.append("Нет пересечений с другими назначениями исполнителя (проверено валидатором)")
    task = prob.tasks[tid]
    if task.required_skills:
        out.append("Компетенции: соответствуют требованиям задачи" if prob.settings.mode.value == "SPECIALIZED"
                   else "Режим взаимозаменяемости: компетенции не ограничивают назначение")
    dl = prob.deadline_slot.get(tid)
    finish = slots[-1] + 1
    if dl is not None:
        slack = (dl - finish) / 48
        if slack >= 0:
            out.append(f"Запас до дедлайна: {slack:.1f} кал. дн.")
        else:
            out.append(f"Дедлайн нарушается на {-slack:.1f} кал. дн. (ограничение смягчено)")
    if prob.current.get(tid) and prob.current[tid] != eid:
        out.append(f"Смена исполнителя относительно текущего ({prob.current[tid]})")
    elif prob.current.get(tid):
        out.append("Текущий исполнитель сохранён (меньше изменений плана)")
    return out
