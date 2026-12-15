"""Turns validated input into a solver-ready problem.

Responsibilities: effective hours (with explicit fallbacks), fixed commitments,
eligibility, deadlines, dependency resolution, cycle detection and conflict reporting.
Nothing here silently drops a task: every exclusion is recorded in ``conflicts`` or
``warnings``.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field

from statistics import median

import numpy as np

from .calendar_model import build_availability, date_slot, datetime_slot, need_slots
from .models import (
    CLOSED_STATUSES,
    PRIORITY_FACTOR,
    SLOTS_PER_DAY,
    DeadlineType,
    Employee,
    PlanningInput,
    PlanningMode,
    PlanningSettings,
    Task,
)

DEFAULT_HOURS = 8.0


class CycleError(ValueError):
    def __init__(self, members: list[str]):
        super().__init__(f"dependency cycle among tasks: {', '.join(members)}")
        self.members = members


@dataclass(frozen=True)
class FixedPlan:
    task_id: str
    employee_id: str
    slots: tuple[int, ...]

    @property
    def start(self) -> int:
        return self.slots[0]

    @property
    def end(self) -> int:  # exclusive
        return self.slots[-1] + 1


@dataclass
class Problem:
    settings: PlanningSettings
    n_days: int
    H: int
    employees: dict[str, Employee]
    emp_ids: list[str]
    avail: dict[str, np.ndarray]  # working & free, after fixed commitments are removed
    tasks: dict[str, Task]  # all active tasks (decision + fixed)
    hours: dict[str, float]  # effective remaining hours
    hours_source: dict[str, str]
    decision_ids: list[str]  # tasks the optimizer decides on, input order
    fixed: dict[str, FixedPlan]
    eligible: dict[str, list[str]]
    need: dict[tuple[str, str], int]
    earliest: dict[str, int]
    deadline_slot: dict[str, int | None]  # exclusive end of deadline day
    hard: dict[str, bool]
    deadline_mult: dict[str, int]  # soft tardiness multiplier
    deps: dict[str, list[str]]  # resolved dependencies of every active task
    pw: dict[str, int]  # priority weight (integer, > 0)
    current: dict[str, str | None]
    conflicts: list[dict] = field(default_factory=list)
    warnings: list[dict] = field(default_factory=list)
    unschedulable: list[str] = field(default_factory=list)

    @property
    def decision_set(self) -> set[str]:
        return set(self.decision_ids)

    def dependents(self) -> dict[str, list[str]]:
        out: dict[str, list[str]] = defaultdict(list)
        for k, ds in self.deps.items():
            for d in ds:
                out[d].append(k)
        return out


def topological_order(nodes: list[str], deps: dict[str, list[str]]) -> list[str]:
    """Kahn's algorithm. Raises CycleError with the members of every cycle found."""
    indeg = {n: 0 for n in nodes}
    children: dict[str, list[str]] = defaultdict(list)
    for n in nodes:
        for d in deps.get(n, []):
            if d in indeg:
                indeg[n] += 1
                children[d].append(n)
    queue = sorted(n for n, v in indeg.items() if v == 0)
    order: list[str] = []
    while queue:
        n = queue.pop(0)
        order.append(n)
        for c in sorted(children[n]):
            indeg[c] -= 1
            if indeg[c] == 0:
                queue.append(c)
    if len(order) != len(nodes):
        raise CycleError(sorted(n for n in nodes if indeg[n] > 0))
    return order


def prepare(inp: PlanningInput) -> Problem:
    s = inp.settings
    n_days = s.horizon_days
    H = n_days * SLOTS_PER_DAY
    conflicts: list[dict] = []
    warnings: list[dict] = []

    employees = {e.id: e for e in inp.employees}
    emp_ids = [e.id for e in inp.employees]
    avail = {e.id: build_availability(e, s, n_days)[0] for e in inp.employees}
    for e in inp.employees:
        if not e.available_for_project_tasks:
            avail[e.id][:] = False
            warnings.append({"code": "EMPLOYEE_NOT_AVAILABLE", "employee_id": e.id,
                             "message": "Сотрудник не доступен для проектных задач"})

    all_tasks = {t.id: t for t in inp.tasks}
    active = {tid: t for tid, t in all_tasks.items() if t.status not in CLOSED_STATUSES}

    # ---- effective hours: remaining -> estimate -> median of same type -> global median
    known = [t.remaining_hours if t.remaining_hours is not None else t.estimate_hours for t in inp.tasks]
    known_hours = [h for h in known if h is not None]
    global_median = median(known_hours) if known_hours else DEFAULT_HOURS
    type_median: dict[str, float] = {}
    by_type: dict[str, list[float]] = defaultdict(list)
    for t in inp.tasks:
        h = t.remaining_hours if t.remaining_hours is not None else t.estimate_hours
        if h is not None:
            by_type[t.task_type].append(h)
    for tp, vals in by_type.items():
        type_median[tp] = median(vals)

    hours: dict[str, float] = {}
    hours_source: dict[str, str] = {}
    for tid, t in active.items():
        if t.remaining_hours is not None:
            hours[tid], hours_source[tid] = t.remaining_hours, "MANUAL_REMAINING"
        elif t.estimate_hours is not None:
            hours[tid], hours_source[tid] = t.estimate_hours, "MANUAL_ESTIMATE"
        elif t.task_type in type_median:
            hours[tid], hours_source[tid] = type_median[t.task_type], "COLD_START_TYPE_MEDIAN"
            warnings.append({"code": "NO_ESTIMATE", "task_id": tid,
                             "message": "Оценки нет: использована медиана по типу задачи"})
        else:
            hours[tid], hours_source[tid] = global_median if known_hours else DEFAULT_HOURS, "COLD_START_DEFAULT"
            warnings.append({"code": "NO_ESTIMATE", "task_id": tid,
                             "message": "Оценки нет и нет сопоставимых задач: использовано значение по умолчанию"})

    # zero remaining work is closed in the plan without slots
    zero = [tid for tid in active if hours[tid] <= 0]
    for tid in zero:
        warnings.append({"code": "ZERO_REMAINING", "task_id": tid,
                         "message": "Остаток трудоёмкости 0: задача не требует слотов"})
    live = {tid: t for tid, t in active.items() if tid not in zero}

    # ---- unknown dependencies
    deps: dict[str, list[str]] = {}
    for tid, t in live.items():
        resolved = []
        for d in t.depends_on:
            if d not in all_tasks:
                conflicts.append({"code": "UNKNOWN_DEPENDENCY", "task_id": tid, "dependency_id": d,
                                  "message": f"Зависимость {d} не найдена"})
                continue
            if d in active and d not in zero:
                resolved.append(d)
        deps[tid] = resolved

    cycle_nodes = list(live)
    topological_order(cycle_nodes, deps)  # raises CycleError

    # ---- fixed commitments (manual lock or frozen published plan)
    fixed: dict[str, FixedPlan] = {}
    for tid, t in live.items():
        fx = t.fixed
        if fx is None and t.planned is not None and s.freeze_until is not None:
            if t.planned.start.date() < s.freeze_until:
                fx = t.planned
        if fx is None:
            continue
        emp = employees.get(fx.employee_id)
        if emp is None:
            conflicts.append({"code": "FIXED_UNKNOWN_EMPLOYEE", "task_id": tid,
                              "message": f"Фиксированный исполнитель {fx.employee_id} не найден"})
            continue
        start = datetime_slot(s.horizon_start, fx.start)
        n_fixed = need_slots(hours[tid], emp.focus_factor)
        if not (0 <= start < H):
            conflicts.append({"code": "FIXED_OUT_OF_HORIZON", "task_id": tid,
                              "message": "Фиксированный старт вне горизонта планирования"})
            continue
        free = np.flatnonzero(avail[emp.id][start:])[:n_fixed] + start
        if len(free) < n_fixed or int(free[0]) != start:
            conflicts.append({"code": "FIXED_CONFLICT", "task_id": tid,
                              "message": "Фиксированный старт занят или недоступен у исполнителя"})
            continue
        slots = tuple(int(v) for v in free)
        avail[emp.id][list(slots)] = False
        fixed[tid] = FixedPlan(tid, emp.id, slots)

    # ---- decision tasks: eligibility and capacity
    decision_ids: list[str] = []
    eligible: dict[str, list[str]] = {}
    need: dict[tuple[str, str], int] = {}
    earliest: dict[str, int] = {}
    for tid, t in live.items():
        if tid in fixed:
            continue
        decision_ids.append(tid)
        e0 = max(0, date_slot(s.horizon_start, t.earliest_start)) if t.earliest_start else 0
        earliest[tid] = e0
        cands: list[str] = []
        missing_skill_all = True
        pinned = t.pinned_employee
        for eid in emp_ids:
            emp = employees[eid]
            if pinned is not None and eid != pinned:
                continue
            if s.mode == PlanningMode.SPECIALIZED:
                if any(emp.skills.get(sk, 0) < lvl for sk, lvl in t.required_skills.items()):
                    continue
            missing_skill_all = False
            n = need_slots(hours[tid], emp.focus_factor)
            if int(avail[eid][e0:].sum()) < n:
                continue
            need[tid, eid] = n
            cands.append(eid)
        eligible[tid] = cands
        if not cands:
            if pinned is not None:
                code, msg = "PINNED_UNAVAILABLE", "Закреплённый сотрудник недоступен в горизонте или не подходит по компетенциям"
            elif s.mode == PlanningMode.SPECIALIZED and missing_skill_all:
                code, msg = "NO_SKILLED_EMPLOYEE", "Нет сотрудников с требуемыми компетенциями"
            else:
                code, msg = "NO_CAPACITY", "Нет сотрудника с достаточной свободной мощностью в горизонте"
            conflicts.append({"code": code, "task_id": tid, "message": msg})

    # tasks that depend on an unschedulable task cannot be scheduled either
    unschedulable = {tid for tid in decision_ids if not eligible[tid]}
    changed = True
    while changed:
        changed = False
        for tid in decision_ids:
            if tid in unschedulable:
                continue
            if any(d in unschedulable for d in deps[tid]):
                unschedulable.add(tid)
                conflicts.append({"code": "DEPENDS_ON_UNSCHEDULABLE", "task_id": tid,
                                  "message": "Зависит от задачи, для которой нет допустимого исполнителя"})
                changed = True

    decision_ids = [tid for tid in decision_ids if tid not in unschedulable]
    for tid in unschedulable:
        eligible[tid] = []

    # ---- deadlines
    deadline_slot: dict[str, int | None] = {}
    hard: dict[str, bool] = {}
    deadline_mult: dict[str, int] = {}
    for tid, t in live.items():
        if t.deadline is None or t.deadline_type == DeadlineType.NONE:
            deadline_slot[tid] = None
            hard[tid] = False
            deadline_mult[tid] = 0
            continue
        dl = date_slot(s.horizon_start, t.deadline) + SLOTS_PER_DAY  # exclusive end of the deadline day
        deadline_slot[tid] = dl
        hard[tid] = t.deadline_type == DeadlineType.HARD and s.hard_deadlines
        deadline_mult[tid] = 2 if t.deadline_type == DeadlineType.INTERNAL_SLA else 1
        if dl <= 0 and t.deadline_type == DeadlineType.HARD:
            warnings.append({"code": "DEADLINE_BEFORE_HORIZON", "task_id": tid,
                             "message": "Жёсткий дедлайн раньше начала горизонта"})

    # ---- priority weights (integer, used by the objective and heuristics)
    pw: dict[str, int] = {}
    for tid in live:
        t = live[tid]
        pw[tid] = max(1, round(100 * PRIORITY_FACTOR[t.priority.value] * t.business_value / 5))

    return Problem(
        settings=s,
        n_days=n_days,
        H=H,
        employees=employees,
        emp_ids=emp_ids,
        avail=avail,
        tasks=live,
        hours=hours,
        hours_source=hours_source,
        decision_ids=decision_ids,
        fixed=fixed,
        eligible=eligible,
        need=need,
        earliest=earliest,
        deadline_slot=deadline_slot,
        hard=hard,
        deadline_mult=deadline_mult,
        deps=deps,
        pw=pw,
        current={tid: t.current_assignee for tid, t in live.items()},
        conflicts=conflicts,
        warnings=warnings,
        unschedulable=sorted(unschedulable),
    )


def fixed_slots_by_employee(prob: Problem) -> dict[str, int]:
    counts: dict[str, int] = defaultdict(int)
    for fp in prob.fixed.values():
        counts[fp.employee_id] += 1
    return counts


def fixed_end(prob: Problem, tid: str) -> int | None:
    fp = prob.fixed.get(tid)
    return fp.end if fp else None


