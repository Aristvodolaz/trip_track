"""Planning pipeline: input -> problem -> priorities -> heuristic -> CP-SAT -> validation -> forecast -> explanations.

Status semantics (never upgraded silently):
  OPTIMAL     CP-SAT proved optimality for the model as built.
  FEASIBLE    A feasible plan was found; optimality is not proven (time limit or relaxation).
  INFEASIBLE  Some tasks have no admissible assignee or hard constraints conflict. The
              response lists the conflicts and, when possible, a relaxed plan.
  UNKNOWN     The solver stopped without a solution; the heuristic plan is returned as fallback.
  EMPTY / NO_RESOURCES / INVALID_INPUT  Preconditions not met; nothing is planned.
"""

from __future__ import annotations

from time import perf_counter
from typing import Callable

from .calendar_model import build_availability, slot_datetime
from .cpsat import candidate_sets, estimate_variables, solve_cpsat
from .explain import alternatives, reasons
from .forecast import run_forecast
from .heuristic import best_heuristic, take
from .models import PlanningInput
from .objective import evaluate, resolve_weights
from .priority import compute_priorities
from .problem import CycleError, Problem, prepare, topological_order
from .validator import validate_schedule


VARIABLE_BUDGET = 60_000  # above this, CP-SAT uses a restricted candidate set (see cpsat.candidate_sets)
CANDIDATE_LIMIT = 5
MODEL_VARIABLE_LIMIT = 400_000  # above this even the restricted model is skipped (measured limit, see docs)


def _restricted_estimate(prob, heur) -> int:
    cands = candidate_sets(prob, heur, CANDIDATE_LIMIT)
    total = 0
    for k, eids in cands.items():
        e0 = prob.earliest[k]
        for eid in eids:
            total += int(prob.avail[eid][e0:].sum())
    return total


def _envelope(inp: PlanningInput, status: str, message: str, **extra) -> dict:
    s = inp.settings
    base = {
        "status": status,
        "message": message,
        "is_proven_optimal": False,
        "relaxed": False,
        "strategy": s.strategy.value,
        "mode": s.mode.value,
        "synthetic": inp.synthetic,
        "horizon": {"start": s.horizon_start.isoformat(), "days": s.horizon_days, "slot_minutes": 30},
        "assignments": [],
        "unscheduled": [],
        "conflicts": [],
        "warnings": [],
        "capacity": {},
        "priorities": {},
        "forecast": None,
        "validation": None,
        "comparison": None,
        "solver": None,
        "timings_s": {},
    }
    base.update(extra)
    return base


def deadline_iso(prob: Problem, dl_exclusive: int) -> str:
    """Deadlines are stored as the exclusive end of the deadline day; show its last slot (23:30 of that day)."""
    return slot_datetime(prob.settings.horizon_start, dl_exclusive - 1).isoformat()


def _lower_bound_conflicts(prob: Problem) -> list[dict]:
    """Hard deadlines that are unreachable even with full capacity, respecting dependency chains.

    Forward pass in topological order: each task's earliest possible start is the latest of its own
    earliest start and the earliest possible finish of its dependencies. Resource contention is ignored,
    so a reported conflict is a true impossibility, not a heuristic artefact.
    """
    out = []
    lb: dict[str, int] = {}
    for tid in topological_order(list(prob.tasks), prob.deps):
        if tid in prob.fixed:
            lb[tid] = prob.fixed[tid].end
            continue
        if tid not in prob.decision_set:
            continue
        e0 = max([prob.earliest[tid]] + [lb[d] for d in prob.deps[tid] if d in lb])
        best = None
        for eid in prob.eligible[tid]:
            slots = take(prob.avail[eid], e0, prob.need[tid, eid])
            if slots is not None:
                finish = int(slots[-1]) + 1
                best = finish if best is None else min(best, finish)
        if best is None:
            continue
        lb[tid] = best
        dl = prob.deadline_slot.get(tid)
        if dl is not None and prob.hard[tid] and best > dl:
            out.append({
                "code": "HARD_DEADLINE_UNREACHABLE",
                "task_id": tid,
                "earliest_possible_finish": slot_datetime(prob.settings.horizon_start, best).isoformat(),
                "deadline": deadline_iso(prob, dl),
                "message": ("Жёсткий дедлайн физически недостижим даже при полной мощности исполнителя "
                            "с учётом цепочки зависимостей"),
            })
    return out


def _assignments(prob: Problem, schedule: dict, priorities: dict, valid: bool) -> list[dict]:
    rows = []
    for tid in sorted(schedule, key=lambda k: (schedule[k][1][0], k)):
        eid, slots = schedule[tid]
        t = prob.tasks[tid]
        dl = prob.deadline_slot.get(tid)
        fixed = tid in prob.fixed
        rows.append({
            "task_id": tid,
            "title": t.title,
            "project": t.project,
            "employee_id": eid,
            "start": slot_datetime(prob.settings.horizon_start, slots[0]).isoformat(),
            "finish": slot_datetime(prob.settings.horizon_start, slots[-1] + 1).isoformat(),
            "hours": round(prob.hours[tid], 2),
            "slots": len(slots),
            "priority_score": priorities.get(tid, {}).get("score"),
            "deadline": deadline_iso(prob, dl) if dl is not None else None,
            "deadline_type": t.deadline_type.value,
            "fixed": fixed,
            "reasons": ["Зафиксировано вручную или заморожено планом"] if fixed
            else reasons(prob, schedule, tid, valid),
            "alternatives": [] if fixed else alternatives(prob, schedule, tid),
        })
    return rows


def optimize(inp: PlanningInput, progress: Callable[[str], None] | None = None) -> dict:
    t0 = perf_counter()
    stage = progress or (lambda _s: None)
    timings: dict[str, float] = {}
    if not inp.tasks:
        return _envelope(inp, "EMPTY", "Бэклог пуст: нечего планировать")
    if not inp.employees:
        return _envelope(inp, "NO_RESOURCES", "Сотрудники отсутствуют: план не может быть построен")

    try:
        prob = prepare(inp)
    except CycleError as exc:
        return _envelope(inp, "INVALID_INPUT", str(exc), conflicts=[
            {"code": "DEPENDENCY_CYCLE", "task_ids": exc.members, "message": str(exc)}])
    timings["prepare"] = perf_counter() - t0

    stage("Подготовка данных")
    weights = resolve_weights(inp.settings.strategy, inp.settings.weights)
    priorities = compute_priorities(prob, inp)
    for tid, t in prob.tasks.items():
        if t.priority_override is not None:
            priorities[tid]["score"] = float(t.priority_override)
    timings["priorities"] = perf_counter() - t0

    strategy = inp.settings.strategy
    stage("Эвристика")
    heur = best_heuristic(prob, strategy)
    timings["heuristic"] = perf_counter() - t0
    heur_full = dict(heur.schedule)
    heur_full.update({tid: (fp.employee_id, list(fp.slots)) for tid, fp in prob.fixed.items()})
    heur_eval = evaluate(prob, heur_full, weights)

    solver_info: dict = {"status": "NOT_RUN"}
    final_schedule = heur_full
    status = "FEASIBLE" if not heur.unscheduled else "INFEASIBLE"
    relaxed = False
    cp_eval = None
    message = "План построен эвристикой"

    is_optimal = False
    model_vars = estimate_variables(prob)
    too_large = min(model_vars, _restricted_estimate(prob, heur)) > MODEL_VARIABLE_LIMIT
    if prob.decision_ids and too_large:
        status = "UNKNOWN"
        solver_info = {"status": "SKIPPED_MODEL_TOO_LARGE", "estimated_variables": model_vars,
                       "limit": MODEL_VARIABLE_LIMIT, "relaxed": False}
        message = ("Модель CP-SAT слишком велика для лимита вычислений: показан эвристический план. "
                   "Оптимальность не доказана.")
        prob.warnings.append({"code": "CPSAT_SKIPPED", "message": message})
    elif prob.decision_ids:
        stage("CP-SAT: поиск решения")
        restricted = model_vars > VARIABLE_BUDGET
        cands = candidate_sets(prob, heur, CANDIDATE_LIMIT) if restricted else None
        cp = solve_cpsat(prob, weights, hard_deadlines=inp.settings.hard_deadlines,
                         time_limit_s=inp.settings.time_limit_seconds, workers=inp.settings.workers,
                         hint=heur, candidates=cands)
        timings["cpsat"] = perf_counter() - t0
        hard_status = cp.status
        if cp.status == "INFEASIBLE" and any(prob.hard.values()):
            stage("CP-SAT: смягчённые дедлайны")
            cp = solve_cpsat(prob, weights, hard_deadlines=False,
                             time_limit_s=inp.settings.time_limit_seconds, workers=inp.settings.workers, hint=heur,
                             candidates=cands)
            relaxed = cp.status in ("OPTIMAL", "FEASIBLE")
            timings["cpsat_relaxed"] = perf_counter() - t0
            if cp.status == "INFEASIBLE":
                prob.conflicts.append({
                    "code": "CAPACITY_OR_HORIZON_INFEASIBLE",
                    "message": ("Даже без жёстких дедлайнов не все задачи помещаются в горизонт при текущей мощности "
                                "и ограничениях. Увеличьте горизонт или мощность (см. /api/capacity/estimate)."),
                })
        solver_info = {
            "status": cp.status,
            "hard_deadline_status": hard_status,
            "objective": cp.objective,
            "best_bound": cp.best_bound,
            "gap": (abs(cp.objective - cp.best_bound) / max(abs(cp.objective), 1e-9)
                    if cp.objective is not None and cp.best_bound is not None else None),
            "wall_time_s": round(cp.wall_time_s, 3),
            "num_variables": cp.num_variables,
            "num_constraints": cp.num_constraints,
            "time_limit_s": inp.settings.time_limit_seconds,
            "workers": inp.settings.workers,
            "relaxed": relaxed,
            "candidate_restriction": restricted,
        }
        if restricted:
            prob.warnings.append({"code": "CANDIDATE_RESTRICTION",
                                  "message": (f"Модель ограничена {CANDIDATE_LIMIT} кандидатами на задачу "
                                              "(эвристический исполнитель + наименее загруженные). "
                                              "Оптимальность доказана только внутри этого набора.")})
        if cp.status in ("OPTIMAL", "FEASIBLE") and not cp.schedule:
            cp.status = "UNKNOWN"
        if cp.status in ("OPTIMAL", "FEASIBLE"):
            final_schedule = cp.schedule
            cp_eval = evaluate(prob, cp.schedule, weights)
            heur_valid = not heur.unscheduled and validate_schedule(prob, heur_full, relaxed=False)["valid"]
            if heur_valid and heur_eval["total"] < cp_eval["total"] - 1e-9:
                # time-limited CP-SAT returned a worse plan than a valid heuristic plan: keep the better one
                final_schedule = heur_full  # cp_eval keeps CP-SAT's own value for the comparison section
                relaxed = False
                solver_info["solver_choice"] = "HEURISTIC"
                status = "FEASIBLE"
                message = ("Эвристика дала лучшее допустимое решение, чем CP-SAT за лимит времени; "
                           "оптимальность не доказана")
                is_optimal = False
            else:
                solver_info["solver_choice"] = "CPSAT"
                # a relaxed plan is optimal only for the relaxed problem: the requested problem is infeasible
                status = "INFEASIBLE" if relaxed else cp.status
                if relaxed:
                    message = ("Жёсткие дедлайны не выполнимы одновременно: показан план со смягчением "
                               "(он оптимален только для смягчённой задачи), нарушения перечислены в конфликтах")
                elif cp.status == "OPTIMAL" and restricted:
                    message = "Оптимально в ограниченном наборе кандидатов (полная модель слишком велика)"
                elif cp.status == "OPTIMAL":
                    message = "Оптимальное решение CP-SAT (доказано солвером)"
                else:
                    message = "Допустимое решение CP-SAT; оптимальность не доказана (лимит времени)"
                is_optimal = cp.status == "OPTIMAL" and not relaxed and not restricted
        elif cp.status == "INFEASIBLE":
            status = "INFEASIBLE"
            message = "Допустимого решения нет; показан эвристический частичный план"
            is_optimal = False
        else:
            status = "UNKNOWN"
            message = f"Солвер не вернул решение ({cp.status}); показан эвристический план"
            is_optimal = False
    elif prob.unschedulable:
        status = "INFEASIBLE"
        message = "Часть задач не может быть назначена"

    missing = (set(prob.decision_ids) - set(final_schedule)) | set(prob.unschedulable)
    if missing:
        # coverage rule: a plan that leaves tasks out is never reported as a complete solution
        status = "INFEASIBLE"
        is_optimal = False
        message = f"Не назначено задач: {len(missing)}. Причины — в списке конфликтов"
    lb_conflicts = _lower_bound_conflicts(prob) if status == "INFEASIBLE" else []
    timings["solve_total"] = perf_counter() - t0

    stage("Валидация и прогноз")
    validation = validate_schedule(prob, final_schedule, relaxed=relaxed)
    if relaxed and validation["deadline_relaxed"]:
        prob.conflicts.append({
            "code": "HARD_DEADLINE_RELAXED",
            "task_ids": validation["deadline_relaxed"],
            "message": ("Жёсткие дедлайны этих задач не выполнимы одновременно при текущих ограничениях: "
                        "план построен со смягчением. Решения: увеличить мощность, сдвинуть дедлайн "
                        "или снизить нагрузку (см. /api/capacity/estimate)."),
        })
    forecast = run_forecast(prob, inp, final_schedule)
    timings["forecast"] = perf_counter() - t0

    comparison = {
        "heuristic": {
            "objective": round(heur_eval["total"], 6),
            "components": {k: round(v, 6) for k, v in heur_eval["components"].items()},
            "unscheduled": heur.unscheduled,
        },
        "cpsat": None if cp_eval is None else {
            "objective": round(cp_eval["total"], 6),
            "components": {k: round(v, 6) for k, v in cp_eval["components"].items()},
        },
        "improvement_pct": None if cp_eval is None or heur_eval["total"] == 0 else round(
            100 * (heur_eval["total"] - cp_eval["total"]) / heur_eval["total"], 2),
        "note": "Сравнение по одной нормализованной целевой функции (меньше — лучше).",
    }

    return _envelope(
        inp,
        status,
        message,
        is_proven_optimal=is_optimal,
        relaxed=relaxed,
        weights=weights,
        assignments=_assignments(prob, final_schedule, priorities, validation["valid"]),
        unscheduled=sorted(missing),
        conflicts=prob.conflicts + lb_conflicts,
        warnings=prob.warnings,
        capacity={eid: _calendar_summary(prob, eid) for eid in prob.emp_ids},
        priorities=priorities,
        forecast=forecast,
        validation=validation,
        comparison=comparison,
        solver=solver_info,
        timings_s={k: round(v, 3) for k, v in timings.items()},
    )


def _calendar_summary(prob: Problem, eid: str) -> dict:
    _, breakdown = build_availability(prob.employees[eid], prob.settings, prob.n_days)
    return breakdown.as_dict()
