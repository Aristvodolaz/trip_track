"""Multi-criteria objective: strategy presets, normalisation and an independent evaluator.

Every component is normalised to roughly [0, 1] before weighting, so weights are
comparable and documented in docs/OPTIMIZATION_MODEL.md. The same formula is used
by the CP-SAT model (as integer coefficients) and by ``evaluate`` (as floats), so the
heuristic and CP-SAT results can be compared on one scale.
"""

from __future__ import annotations

from dataclasses import dataclass

from .models import Strategy, Weights
from .problem import Problem

COMPONENTS = ("tardiness", "completion", "makespan", "change", "balance", "wip")

# Documented presets. Weights are a managerial choice, not a hidden business rule.
STRATEGY_PRESETS: dict[Strategy, Weights] = {
    Strategy.EDD: Weights(tardiness=0.60, completion=0.15, makespan=0.05, change=0.10, balance=0.05, wip=0.05),
    Strategy.BUSINESS_VALUE: Weights(tardiness=0.20, completion=0.50, makespan=0.05, change=0.10, balance=0.05, wip=0.10),
    Strategy.SPT: Weights(tardiness=0.10, completion=0.60, makespan=0.05, change=0.10, balance=0.05, wip=0.10),
    Strategy.BALANCED_WORKLOAD: Weights(tardiness=0.20, completion=0.10, makespan=0.10, change=0.10, balance=0.40, wip=0.10),
    Strategy.MIN_TARDINESS: Weights(tardiness=0.85, completion=0.05, makespan=0.03, change=0.03, balance=0.02, wip=0.02),
    Strategy.MAX_THROUGHPUT: Weights(tardiness=0.10, completion=0.10, makespan=0.60, change=0.10, balance=0.05, wip=0.05),
    Strategy.BALANCED: Weights(tardiness=0.30, completion=0.20, makespan=0.10, change=0.15, balance=0.15, wip=0.10),
}


def resolve_weights(strategy: Strategy, override: Weights | None) -> dict[str, float]:
    base = (override or STRATEGY_PRESETS[strategy]).model_dump()
    total = sum(base.values())
    if total <= 0:
        raise ValueError("at least one objective weight must be positive")
    return {k: v / total for k, v in base.items()}


@dataclass(frozen=True)
class Scale:
    sum_pw: float
    H: float
    n_decision: float


def scale_of(prob: Problem) -> Scale:
    sum_pw = float(sum(prob.pw[k] for k in prob.decision_ids)) or 1.0
    return Scale(sum_pw=sum_pw, H=float(prob.H), n_decision=float(max(1, len(prob.decision_ids))))


def evaluate(prob: Problem, schedule: dict[str, tuple[str, list[int]]], weights: dict[str, float]) -> dict:
    """Objective value of a complete schedule (decision + fixed tasks).

    ``schedule`` maps task id -> (employee id, sorted slot list). Hard constraints are
    not checked here; that is the validator's job.
    """
    sc = scale_of(prob)
    tard = 0.0
    comp = 0.0
    changes = 0
    load: dict[str, int] = {e: 0 for e in prob.emp_ids}
    count: dict[str, int] = {e: 0 for e in prob.emp_ids}
    for fp in prob.fixed.values():
        count[fp.employee_id] += 1
        load[fp.employee_id] += len(fp.slots)
    makespan = 0
    for tid, (eid, slots) in schedule.items():
        end = slots[-1] + 1
        makespan = max(makespan, end)
        if tid in prob.fixed:
            continue
        load[eid] += len(slots)
        count[eid] += 1
        pw = prob.pw[tid]
        comp += pw * end
        dl = prob.deadline_slot.get(tid)
        if dl is not None:
            tard += prob.deadline_mult[tid] * pw * max(0, end - dl)
        cur = prob.current.get(tid)
        if cur is not None and cur != eid:
            changes += 1
    # unscheduled decision tasks are penalised as finishing at the horizon end (never silently free)
    for tid in prob.decision_ids:
        if tid in schedule:
            continue
        pw = prob.pw[tid]
        comp += pw * prob.H
        dl = prob.deadline_slot.get(tid)
        if dl is not None:
            tard += prob.deadline_mult[tid] * pw * max(0, prob.H - dl)
        makespan = max(makespan, prob.H)
    wip_over = sum(max(0, count[e] - prob.employees[e].max_wip) for e in prob.emp_ids)
    max_load = max(load.values()) if load else 0
    comps = {
        "tardiness": tard / (sc.H * sc.sum_pw),
        "completion": comp / (sc.H * sc.sum_pw),
        "makespan": makespan / sc.H,
        "change": changes / sc.n_decision,
        "balance": max_load / sc.H,
        "wip": wip_over / sc.n_decision,
    }
    total = sum(weights[c] * comps[c] for c in COMPONENTS)
    return {"total": total, "components": comps, "raw": {"changes": changes, "wip_over": wip_over,
                                                          "max_load_slots": max_load, "makespan_slot": makespan}}
