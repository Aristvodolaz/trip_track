"""Explainable priority score (0-100) for every active task.

The score is a weighted sum of normalised components. Each component is reported with
its value and contribution, and a short human-readable reason is produced for the big
ones, so a manager can see why a task is high in the list. A manual override replaces
the computed score but keeps the components for transparency.

The score depends only on static facts (calendar start, estimates, dependencies,
deadlines, age), not on a previous forecast, so there is no feedback loop.
Anti-starvation: the ``aging`` component grows with time in the backlog.
"""

from __future__ import annotations

from .calendar_model import SLOTS_PER_DAY
from .models import PRIORITY_FACTOR, PlanningInput
from .problem import Problem, topological_order

WEIGHTS: dict[str, float] = {
    "value": 0.15,
    "priority": 0.20,
    "urgency": 0.25,
    "effort": 0.05,
    "risk": 0.15,
    "dependents": 0.10,
    "critical_path": 0.05,
    "aging": 0.05,
}
_LABELS = {
    "value": "бизнес-ценность",
    "priority": "ручной приоритет",
    "urgency": "близость дедлайна",
    "effort": "оставшаяся трудоёмкость",
    "risk": "риск просрочки",
    "dependents": "блокирует другие задачи",
    "critical_path": "на критическом пути",
    "aging": "время в бэклоге",
}


def _clamp(v: float) -> float:
    return max(0.0, min(1.0, v))


def compute_priorities(prob: Problem, inp: PlanningInput) -> dict[str, dict]:
    tasks = prob.tasks
    if not tasks:
        return {}
    order = topological_order(list(tasks), prob.deps)
    dependents = prob.dependents()

    # transitive dependents count
    trans: dict[str, int] = {}
    for tid in reversed(order):
        seen: set[str] = set()
        stack = list(dependents.get(tid, []))
        while stack:
            c = stack.pop()
            if c not in seen:
                seen.add(c)
                stack.extend(dependents.get(c, []))
        trans[tid] = len(seen)

    # longest remaining chain (hours) from each task to the end of its dependents
    tail: dict[str, float] = {}
    for tid in reversed(order):
        tail[tid] = prob.hours[tid] + max((tail[c] for c in dependents.get(tid, [])), default=0.0)
    max_tail = max(tail.values())

    cap_cache: dict[tuple[str, int], float] = {}
    horizon = inp.settings.horizon_start
    out: dict[str, dict] = {}
    for tid, t in tasks.items():
        comp: dict[str, float] = {}
        comp["value"] = _clamp((t.business_value - 1) / 9)
        comp["priority"] = PRIORITY_FACTOR[t.priority.value] / PRIORITY_FACTOR["CRITICAL"]

        dl = prob.deadline_slot.get(tid)
        days_left = dl / SLOTS_PER_DAY if dl is not None else None
        if days_left is None:
            comp["urgency"] = 0.0
            comp["risk"] = 0.0
        else:
            comp["urgency"] = 1.0 if days_left <= 0 else _clamp(1 - days_left / 30)
            # risk: share of the deadline window the task needs on its best eligible employee
            cap = 0.0
            for eid in prob.eligible.get(tid, []) or prob.emp_ids:
                key = (eid, dl)
                if key not in cap_cache:
                    cap_cache[key] = float(prob.avail[eid][:max(dl, 0)].sum()) / 2 * prob.employees[eid].focus_factor
                cap = max(cap, cap_cache[key])
            comp["risk"] = 1.0 if cap <= 0 else _clamp(prob.hours[tid] / cap)
        comp["effort"] = _clamp(prob.hours[tid] / 40)
        comp["dependents"] = _clamp(trans[tid] / 5)
        comp["critical_path"] = 1.0 if max_tail > 0 and tail[tid] >= max_tail - 1e-9 else 0.0
        days_in_backlog = (horizon - t.created_at).days if t.created_at else 0
        comp["aging"] = _clamp(max(0, days_in_backlog) / 30)

        contrib = {k: round(WEIGHTS[k] * comp[k], 4) for k in WEIGHTS}
        score = round(100 * sum(contrib.values()), 1)
        reasons: list[str] = []
        if dl is not None:
            if days_left is not None and days_left <= 0:
                reasons.append("дедлайн уже наступил")
            else:
                reasons.append(f"дедлайн через {days_left:.0f} кал. дн.")
        if trans[tid]:
            reasons.append(f"блокирует {trans[tid]} задач(и)")
        reasons.append(f"оставшаяся трудоёмкость {prob.hours[tid]:g} ч")
        if comp["risk"] >= 0.5:
            reasons.append("прогнозируемый резерв времени недостаточен")
        if comp["critical_path"]:
            reasons.append("на критическом пути")
        if comp["aging"] >= 0.5:
            reasons.append(f"ждёт в бэклоге {days_in_backlog} дн. (защита от бесконечного откладывания)")
        override = t.priority_override
        if override is not None:
            score = float(override)
            reasons.insert(0, "установлен ручной override приоритета")
        top = sorted(contrib.items(), key=lambda kv: kv[1], reverse=True)[:3]
        out[tid] = {
            "score": score,
            "computed_score": round(100 * sum(contrib.values()), 1),
            "override": override,
            "components": {k: {"value": round(comp[k], 3), "contribution": contrib[k], "label": _LABELS[k]}
                           for k in WEIGHTS},
            "top_factors": [_LABELS[k] for k, v in top if v > 0],
            "reasons": reasons,
        }
    return out

