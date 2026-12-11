"""OR-Tools CP-SAT model for task-to-employee scheduling.

Formulation (time-indexed, 30-minute slots):
  a[k,e]      bool  task k is assigned to employee e (exactly one per task)
  x[k,e,t]    bool  employee e works on task k in slot t (only where e is available)
  sum_t x[k,e,t] == need[k,e] * a[k,e]        -> the effort is delivered, preemption allowed
  sum_k x[k,e,t] <= 1                          -> NoOverlap per employee and slot
  y[k,t] == sum_e x[k,e,t]                     -> task k is active in slot t
  s_k <= t and e_k >= t+1 whenever y[k,t]      -> s_k, e_k bracket the active slots
  s_k >= e_j                                   -> precedence (j before k)
  e_k <= deadline                              -> hard deadlines
  load_e, maxload, wip_over_e, tardiness_k     -> balance, WIP limit and lateness terms

Because s_k <= min(active slots) and e_k >= max(active slots) + 1, the precedence and
deadline constraints are sound: real start and end never violate them. Skipped gaps
(idle time while a task waits for a meeting or the next working day) are allowed and
are not counted as effort.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field

from ortools.sat.python import cp_model

from .heuristic import HeuristicResult
from .objective import COMPONENTS, evaluate
from .problem import Problem, fixed_slots_by_employee, fixed_end

SCALE = 1_000_000


@dataclass
class SolveOutcome:
    status: str  # OPTIMAL | FEASIBLE | INFEASIBLE | UNKNOWN | MODEL_INVALID
    schedule: dict[str, tuple[str, list[int]]] = field(default_factory=dict)
    objective: float | None = None  # normalised objective (see objective.py)
    best_bound: float | None = None
    relaxed: bool = False
    wall_time_s: float = 0.0
    num_variables: int = 0
    num_constraints: int = 0
    message: str = ""


def estimate_variables(prob: Problem) -> int:
    """Upper bound of x-variables for the full model (used to choose candidate restriction)."""
    total = 0
    for k in prob.decision_ids:
        e0 = prob.earliest[k]
        for eid in prob.eligible[k]:
            total += int(prob.avail[eid][e0:].sum())
    return total


def candidate_sets(prob: Problem, heur: HeuristicResult, limit: int) -> dict[str, set[str]]:
    """Per task: the heuristic assignee plus the least-loaded other eligible employees (up to ``limit``).

    The heuristic plan therefore always lies inside the model, so CP-SAT can return at least
    that plan. Optimality is then only claimed for the restricted candidate set.
    """
    load = {e: 0 for e in prob.emp_ids}
    for eid, slots in heur.schedule.values():
        load[eid] += len(slots)
    out: dict[str, set[str]] = {}
    for k in prob.decision_ids:
        el = prob.eligible[k]
        if len(el) <= limit or k not in heur.schedule:
            out[k] = set(el)  # unscheduled-by-heuristic tasks keep every eligible candidate
            continue
        chosen = {heur.schedule[k][0]}
        for e in sorted(el, key=lambda e: (load[e], e)):
            if len(chosen) >= limit:
                break
            chosen.add(e)
        out[k] = chosen
    return out


def solve_cpsat(
    prob: Problem,
    weights: dict[str, float],
    *,
    hard_deadlines: bool,
    time_limit_s: float,
    workers: int,
    hint: HeuristicResult | None = None,
    candidates: dict[str, set[str]] | None = None,
) -> SolveOutcome:
    m = cp_model.CpModel()
    H = prob.H
    D = prob.decision_ids
    emps = prob.emp_ids
    fixed_cnt = fixed_slots_by_employee(prob)

    a: dict[tuple[str, str], cp_model.IntVar] = {}
    x: dict[tuple[str, str, int], cp_model.IntVar] = {}
    s: dict[str, cp_model.IntVar] = {}
    en: dict[str, cp_model.IntVar] = {}
    y: dict[tuple[str, int], cp_model.IntVar] = {}
    t_of_e: dict[tuple[str, int], list[cp_model.IntVar]] = defaultdict(list)
    sum_pw = float(sum(prob.pw[k] for k in D)) or 1.0
    n_dec = float(max(1, len(D)))

    for k in D:
        e0 = prob.earliest[k]
        s[k] = m.NewIntVar(e0, H, f"s_{k}")
        en[k] = m.NewIntVar(e0 + 1, H, f"e_{k}")
        el = prob.eligible[k] if candidates is None else [e for e in prob.eligible[k] if e in candidates[k]]
        for eid in el:
            a[k, eid] = m.NewBoolVar(f"a_{k}_{eid}")
        m.AddExactlyOne(a[k, eid] for eid in el)

        by_t: dict[int, list[cp_model.IntVar]] = defaultdict(list)
        for eid in el:
            ts = [int(t) for t in (prob.avail[eid][e0:].nonzero()[0] + e0)]
            vars_e = []
            for t in ts:
                v = m.NewBoolVar(f"x_{k}_{eid}_{t}")
                x[k, eid, t] = v
                vars_e.append(v)
                by_t[t].append(v)
                t_of_e[eid, t].append(v)
            m.Add(sum(vars_e) == prob.need[k, eid] * a[k, eid])

        for t, vs in by_t.items():
            yk = m.NewBoolVar(f"y_{k}_{t}")
            m.Add(sum(vs) == yk)
            m.Add(s[k] <= t).OnlyEnforceIf(yk)
            m.Add(en[k] >= t + 1).OnlyEnforceIf(yk)
            y[k, t] = yk

        dl = prob.deadline_slot.get(k)
        if dl is not None and prob.hard[k] and hard_deadlines:
            m.Add(en[k] <= dl)

    # NoOverlap per employee and slot
    for vs in t_of_e.values():
        if len(vs) > 1:
            m.AddAtMostOne(vs)

    # precedence
    for k in D:
        for d in prob.deps[k]:
            if d in en:
                m.Add(s[k] >= en[d])
            else:
                fe = fixed_end(prob, d)
                if fe is not None:
                    m.Add(s[k] >= fe)

    # loads, makespan and WIP
    cmax = m.NewIntVar(0, H, "cmax")
    for k in D:
        m.Add(cmax >= en[k])
    for fp in prob.fixed.values():
        m.Add(cmax >= fp.end)

    load_vars = {}
    maxload = m.NewIntVar(0, H, "maxload")
    wip_vars = {}
    for eid in emps:
        base = sum(prob.need[k, eid] * a[k, eid] for k in D if (k, eid) in a)
        lv = m.NewIntVar(0, H, f"load_{eid}")
        m.Add(lv == base + sum(len(fp.slots) for fp in prob.fixed.values() if fp.employee_id == eid))
        m.Add(maxload >= lv)
        load_vars[eid] = lv
        cap = prob.employees[eid].max_wip
        wo = m.NewIntVar(0, max(0, len(D)), f"wip_over_{eid}")
        count_expr = sum(a[k, eid] for k in D if (k, eid) in a) + fixed_cnt.get(eid, 0)
        m.Add(wo >= count_expr - cap)
        wip_vars[eid] = wo

    # tardiness (soft deadlines, or hard deadlines when hard_deadlines is False)
    terms = []
    w = weights
    for k in D:
        dl = prob.deadline_slot.get(k)
        if dl is None or (prob.hard[k] and hard_deadlines):
            pass
        else:
            tv = m.NewIntVar(0, H, f"tard_{k}")
            m.Add(tv >= en[k] - dl)
            coef = round(SCALE * w["tardiness"] * prob.pw[k] * prob.deadline_mult[k] / (H * sum_pw))
            if coef:
                terms.append(coef * tv)
        coef_c = round(SCALE * w["completion"] * prob.pw[k] / (H * sum_pw))
        if coef_c:
            terms.append(coef_c * en[k])
        cur = prob.current.get(k)
        if cur is not None and (k, cur) in a:
            coef_ch = round(SCALE * w["change"] / n_dec)
            if coef_ch:
                terms.append(-coef_ch * a[k, cur])  # (1 - a) penalty without the constant
    coef_m = round(SCALE * w["makespan"] / H)
    if coef_m:
        terms.append(coef_m * cmax)
    coef_b = round(SCALE * w["balance"] / H)
    if coef_b:
        terms.append(coef_b * maxload)
    coef_w = round(SCALE * w["wip"] / n_dec)
    if coef_w:
        terms.extend(coef_w * wo for wo in wip_vars.values())
    m.Minimize(sum(terms))

    # warm start from the heuristic
    if hint is not None:
        for k, (eid, slots) in hint.schedule.items():
            if k not in a and (k, eid) not in a:
                continue
            for other in prob.eligible[k]:
                if (k, other) not in a:
                    continue
                m.AddHint(a[k, other], 1 if other == eid else 0)
            on = set(slots)
            for t in range(prob.earliest[k], H):
                if (k, eid, t) in x:
                    m.AddHint(x[k, eid, t], 1 if t in on else 0)
            m.AddHint(s[k], slots[0])
            m.AddHint(en[k], slots[-1] + 1)

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = time_limit_s
    solver.parameters.num_workers = workers
    status = solver.Solve(m)
    status_name = solver.StatusName(status)
    outcome = SolveOutcome(
        status=status_name,
        wall_time_s=solver.WallTime(),
        num_variables=len(m.Proto().variables),
        num_constraints=len(m.Proto().constraints),
    )
    if status_name in ("OPTIMAL", "FEASIBLE"):
        schedule: dict[str, tuple[str, list[int]]] = {}
        for k in D:
            chosen = [eid for eid in prob.eligible[k] if (k, eid) in a and solver.Value(a[k, eid]) == 1]
            if len(chosen) != 1:
                raise RuntimeError(f"solver returned {len(chosen)} assignees for task {k}")
            eid = chosen[0]
            slots = [t for t in range(prob.earliest[k], H) if (k, eid, t) in x and solver.Value(x[k, eid, t]) == 1]
            schedule[k] = (eid, slots)
        for tid, fp in prob.fixed.items():
            schedule[tid] = (fp.employee_id, list(fp.slots))
        outcome.schedule = schedule
        outcome.objective = evaluate(prob, schedule, weights)["total"] if schedule else 0.0
        bound = solver.BestObjectiveBound()
        outcome.best_bound = bound / SCALE if bound == bound else None
    return outcome


__all__ = ["SolveOutcome", "solve_cpsat", "COMPONENTS"]
