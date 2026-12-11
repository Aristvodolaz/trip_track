"""Fast baseline: list scheduling with strategy-dependent ordering.

Tasks are taken in topological order (among ready tasks, by the strategy key) and
each one goes to the eligible employee that finishes it earliest (or, for the
balanced-workload strategy, the least loaded one). The result is always feasible with
respect to calendars, fixed commitments, dependencies and skills, but it is not
guaranteed optimal. It is used as a warm start for CP-SAT and as a comparison baseline.
"""

from __future__ import annotations

import heapq
from dataclasses import dataclass, field

import numpy as np

from .models import Strategy
from .problem import Problem, fixed_end


@dataclass
class HeuristicResult:
    schedule: dict[str, tuple[str, list[int]]] = field(default_factory=dict)  # decision tasks only
    unscheduled: list[str] = field(default_factory=list)


def take(free: np.ndarray, start: int, n: int) -> np.ndarray | None:
    """First ``n`` free slots at or after ``start``; None when not enough exist."""
    idx = np.flatnonzero(free[start:]) + start
    if idx.shape[0] < n:
        return None
    return idx[:n]


def _sort_key(prob: Problem, strategy: Strategy, tid: str) -> tuple:
    if strategy == "LPT":  # longest effort first: large tasks need contiguous-ish calendars early
        return (-prob.hours[tid], tid)
    dl = prob.deadline_slot.get(tid)
    dl_key = dl if dl is not None else prob.H + prob.H  # no deadline goes last
    hours = prob.hours[tid]
    pw = prob.pw[tid]
    if strategy == Strategy.EDD:
        return (dl_key, -pw, tid)
    if strategy == Strategy.BUSINESS_VALUE:
        return (-pw, dl_key, tid)
    if strategy in (Strategy.SPT, Strategy.MAX_THROUGHPUT):
        return (hours, dl_key, tid)
    if strategy == Strategy.MIN_TARDINESS:
        slack = dl_key - (prob.earliest[tid] + hours * 2)
        return (slack, -pw, tid)
    if strategy == Strategy.BALANCED_WORKLOAD:
        return (-pw, dl_key, tid)
    # BALANCED: deadline urgency and value combined
    return (dl_key / (2 * prob.H) - pw / 1000.0, tid)


def run_heuristic(prob: Problem, strategy: Strategy | str) -> HeuristicResult:
    free = {e: prob.avail[e].copy() for e in prob.emp_ids}
    load = {e: 0 for e in prob.emp_ids}
    decision = prob.decision_set
    pending = {k: {d for d in prob.deps[k] if d in decision} for k in prob.decision_ids}
    dependents = prob.dependents()
    ends: dict[str, int] = {}
    result = HeuristicResult()

    heap = [(_sort_key(prob, strategy, k), k) for k in prob.decision_ids if not pending[k]]
    heapq.heapify(heap)
    while heap:
        _, k = heapq.heappop(heap)
        earliest = prob.earliest[k]
        for d in prob.deps[k]:
            if d in ends:
                earliest = max(earliest, ends[d])
            else:
                fe = fixed_end(prob, d)
                if fe is not None:
                    earliest = max(earliest, fe)

        best = None
        dl = prob.deadline_slot.get(k)
        must_meet = dl is not None and prob.hard[k]
        for eid in prob.eligible[k]:
            slots = take(free[eid], earliest, prob.need[k, eid])
            if slots is None:
                continue
            finish = int(slots[-1]) + 1
            if must_meet and finish > dl:
                continue  # a hard deadline is a constraint, not a preference
            if strategy == Strategy.BALANCED_WORKLOAD:
                rank = (load[eid], finish, eid)
            else:
                rank = (finish, load[eid], eid)
            if best is None or rank < best[0]:
                best = (rank, eid, slots)
        if best is None:
            continue  # stays unscheduled; reported by the caller
        _, eid, slots = best
        free[eid][slots] = False
        load[eid] += prob.need[k, eid]
        ends[k] = int(slots[-1]) + 1
        result.schedule[k] = (eid, [int(v) for v in slots])
        for c in dependents.get(k, []):
            if c in pending and k in pending[c]:
                pending[c].discard(k)
                if not pending[c]:
                    heapq.heappush(heap, (_sort_key(prob, strategy, c), c))

    result.unscheduled = [k for k in prob.decision_ids if k not in result.schedule]
    return result


def best_heuristic(prob: Problem, strategy: Strategy) -> HeuristicResult:
    """Strategy ordering first; if tasks remain unscheduled, retry with longest-effort-first and keep the better plan."""
    first = run_heuristic(prob, strategy)
    if not first.unscheduled:
        return first
    second = run_heuristic(prob, "LPT")
    return second if len(second.unscheduled) < len(first.unscheduled) else first
