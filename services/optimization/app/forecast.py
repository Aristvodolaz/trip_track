"""Forecasting: three levels with explicit sources.

Level 1 - cold start: three-point estimate (O, M, P) when given, otherwise the
  configurable factors ``optimistic_factor`` and ``uncertainty_pessimistic``.
Level 2 - historical calibration: when at least ``MIN_HISTORY`` comparable tasks
  exist, the ratio actual/estimate (P10, median, P90) replaces the cold-start factors.
Level 3 - Monte Carlo: the chosen plan is replayed ``runs`` times with sampled effort,
  random blocking delays and sequential employee queues, respecting dependencies,
  calendars and fixed commitments. Results are P50/P80/P90 dates and deadline probabilities.

The output states its source per task and its confidence. Estimates from very little
data are labelled LOW confidence rather than presented as precise.
"""

from __future__ import annotations

import numpy as np

from .calendar_model import build_availability, slot_datetime
from .models import SLOTS_PER_DAY, HistoricalTask, PlanningInput
from .problem import Problem

MIN_HISTORY = 10


def calibrate(history: list[HistoricalTask]) -> dict:
    ratios = np.array([h.actual_hours / h.estimate_hours for h in history if h.actual_hours > 0 and h.estimate_hours > 0])
    n = int(ratios.shape[0])
    if n < MIN_HISTORY:
        return {"sufficient": False, "n": n, "min_required": MIN_HISTORY, "lo": None, "mode": None, "hi": None,
                "median_ratio": float(np.median(ratios)) if n else None}
    lo, mode, hi = (float(v) for v in np.quantile(ratios, [0.1, 0.5, 0.9]))
    return {"sufficient": True, "n": n, "min_required": MIN_HISTORY, "lo": lo, "mode": mode, "hi": hi,
            "median_ratio": mode}


def _tri(rng: np.random.Generator, lo: float, mode: float, hi: float, runs: int) -> np.ndarray:
    lo, hi = min(lo, mode), max(hi, mode)
    if hi - lo < 1e-9:
        return np.full(runs, mode)
    return rng.triangular(lo, mode, hi, size=runs)


def _factors(prob: Problem, inp: PlanningInput, calib: dict) -> dict[str, tuple[float, float, float, str]]:
    s = inp.settings
    out: dict[str, tuple[float, float, float, str]] = {}
    for tid, t in prob.tasks.items():
        est = prob.hours[tid]
        if t.optimistic_hours is not None and t.pessimistic_hours is not None and est > 0:
            out[tid] = (t.optimistic_hours / est, 1.0, t.pessimistic_hours / est, "THREE_POINT")
        elif calib["sufficient"]:
            out[tid] = (calib["lo"], calib["mode"], calib["hi"], f"HISTORICAL(n={calib['n']})")
        else:
            out[tid] = (s.optimistic_factor, 1.0, 1.0 + s.uncertainty_pessimistic, "COLD_START")
    return out


def run_forecast(prob: Problem, inp: PlanningInput, schedule: dict[str, tuple[str, list[int]]]) -> dict:
    s = inp.settings
    runs = s.simulation_runs
    rng = np.random.default_rng(s.seed)
    calib = calibrate(inp.history)
    factors = _factors(prob, inp, calib)

    # extended calendar: the plan may run past the horizon; the working pattern repeats
    ext_days = prob.n_days * 2
    H_ext = ext_days * SLOTS_PER_DAY
    idx: dict[str, np.ndarray] = {}
    for e in prob.employees.values():
        mask = build_availability(e, s, ext_days)[0]
        idx[e.id] = np.flatnonzero(mask)

    order = sorted(schedule, key=lambda k: schedule[k][1][0])
    dep_end: dict[str, np.ndarray] = {}
    free_ptr: dict[str, np.ndarray] = {e: np.zeros(runs, dtype=np.int64) for e in prob.employees}
    start_rec: dict[str, np.ndarray] = {}
    end_rec: dict[str, np.ndarray] = {}
    censored: dict[str, int] = {}

    for tid in order:
        eid, _ = schedule[tid]
        emp = prob.employees[eid]
        lo, mode, hi, _src = factors[tid]
        mult = _tri(rng, lo, mode, hi, runs)
        effort_slots = np.maximum(1, np.ceil(np.round(prob.hours[tid] * mult * 2 / emp.focus_factor, 9))).astype(np.int64)
        blocked = rng.random(runs) < s.block_probability
        delay_days = rng.integers(1, 4, size=runs)

        start = np.full(runs, prob.earliest.get(tid, 0), dtype=np.int64)
        if tid in prob.fixed:
            start = np.maximum(start, prob.fixed[tid].start)
        for d in prob.deps.get(tid, []):
            if d in dep_end:
                start = np.maximum(start, dep_end[d])
        start = np.maximum(start, free_ptr[eid])
        start = start + blocked * delay_days * SLOTS_PER_DAY

        arr = idx[eid]
        n_av = arr.shape[0]
        p = np.searchsorted(arr, start, side="left")
        last = p + effort_slots - 1
        ok = last < n_av
        first_slot = arr[np.minimum(p, n_av - 1)] if n_av else np.zeros(runs, dtype=np.int64)
        end = np.where(ok, arr[np.minimum(last, n_av - 1)] + 1, 2 * H_ext)
        censored[tid] = int((~ok).sum())
        free_ptr[eid] = end
        dep_end[tid] = end
        start_rec[tid] = first_slot
        end_rec[tid] = end

    per_task: dict[str, dict] = {}
    backlog = np.zeros(runs, dtype=np.int64)
    for tid in order:
        end = end_rec[tid]
        backlog = np.maximum(backlog, end)
        dl = prob.deadline_slot.get(tid)
        p50, p80, p90 = (int(np.percentile(end, q, method="higher")) for q in (50, 80, 90))
        item = {
            "employee_id": schedule[tid][0],
            "source": factors[tid][3],
            "p50_start": slot_datetime(s.horizon_start, int(np.percentile(start_rec[tid], 50, method="higher"))).isoformat(),
            "p50_finish": slot_datetime(s.horizon_start, p50).isoformat(),
            "p80_finish": slot_datetime(s.horizon_start, p80).isoformat(),
            "p90_finish": slot_datetime(s.horizon_start, p90).isoformat(),
            "censored_runs": censored[tid],
            "deadline": None,
            "deadline_probability": None,
            "risk": "NONE",
        }
        if dl is not None:
            prob_on_time = float(np.mean(end <= dl))
            risk = "LOW" if prob_on_time >= 0.9 else ("MEDIUM" if prob_on_time >= 0.7 else "HIGH")
            item.update({"deadline": slot_datetime(s.horizon_start, dl - 1).isoformat(),
                         "deadline_probability": round(prob_on_time, 4), "risk": risk})
        per_task[tid] = item

    bp50, bp80, bp90 = (int(np.percentile(backlog, q, method="higher")) for q in (50, 80, 90))
    confidence = "LOW" if not calib["sufficient"] and all(
        f[3] == "COLD_START" for f in factors.values()) else "MEDIUM"
    return {
        "runs": runs,
        "seed": s.seed,
        "confidence": confidence,
        "calibration": calib,
        "backlog": {
            "p50_finish": slot_datetime(s.horizon_start, bp50).isoformat(),
            "p80_finish": slot_datetime(s.horizon_start, bp80).isoformat(),
            "p90_finish": slot_datetime(s.horizon_start, bp90).isoformat(),
        },
        "tasks": per_task,
        "disclaimer": (
            "Прогноз основан на оценках без исторической калибровки: интервалы широкие, точность ограничена."
            if confidence == "LOW" else "Прогноз основан на исторической калибровке (см. calibration)."
        ),
    }

