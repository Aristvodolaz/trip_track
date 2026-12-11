"""Performance measurements for the spec's scale points. Results are written to benchmarks/results.json.

    .venv\\Scripts\\python.exe benchmark.py [--time-limit 30]

Only measured numbers are written. Instances are random but seeded (same instance on every run).
"""

from __future__ import annotations

import argparse
import json
import platform
import random
import sys
import time
from datetime import date
from pathlib import Path

import psutil

from app.models import PlanningInput
from app.service import optimize

OUT = Path(__file__).parent / "benchmarks" / "results.json"
SCALES = [(13, 50), (50, 500), (100, 1000)]


def instance(n_emp: int, n_task: int, seed: int) -> PlanningInput:
    rng = random.Random(seed)
    employees = [{
        "id": f"E{i:03d}",
        "skills": {"SQL": rng.randint(1, 4)},
        "focus_factor": rng.choice([0.75, 0.8, 0.85]),
        "meetings": [{"weekdays": [0, 1, 2, 3, 4], "start_minute": 600, "duration_minutes": 30}],
    } for i in range(n_emp)]
    tasks = []
    for j in range(n_task):
        t = {"id": f"T{j:04d}", "remaining_hours": rng.choice([4, 6, 8, 12, 16, 24]),
             "priority": rng.choice(["CRITICAL", "HIGH", "MEDIUM", "LOW"]), "business_value": rng.randint(1, 10)}
        if j > 5 and rng.random() < 0.3:
            t["depends_on"] = [f"T{rng.randint(0, j - 1):04d}"]
        if rng.random() < 0.4:
            t["deadline"] = f"2027-01-{rng.randint(5, 28):02d}"
            t["deadline_type"] = rng.choice(["HARD", "SOFT"])
        tasks.append(t)
    return PlanningInput.model_validate({
        "settings": {"horizon_start": "2026-12-14", "horizon_days": 42, "time_limit_seconds": 30, "workers": 8,
                     "simulation_runs": 1000},
        "employees": employees, "tasks": tasks,
    })


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--time-limit", type=float, default=30.0)
    args = ap.parse_args()
    proc = psutil.Process()
    rows = []
    for n_emp, n_task in SCALES:
        inp = instance(n_emp, n_task, seed=1000 + n_emp)
        inp.settings.time_limit_seconds = args.time_limit
        t0 = time.perf_counter()
        r = optimize(inp)
        wall = time.perf_counter() - t0
        rss_mb = proc.memory_info().rss / 2**20
        row = {
            "employees": n_emp,
            "tasks": n_task,
            "status": r["status"],
            "solver_status": (r["solver"] or {}).get("status"),
            "solver_variables": (r["solver"] or {}).get("num_variables"),
            "solver_constraints": (r["solver"] or {}).get("num_constraints"),
            "assigned": len(r["assignments"]),
            "unscheduled": len(r["unscheduled"]),
            "validation_valid": r["validation"]["valid"] if r["validation"] else None,
            "validation_violations": len(r["validation"]["violations"]) if r["validation"] else None,
            "objective_cpsat": (r["comparison"] or {}).get("cpsat") and r["comparison"]["cpsat"]["objective"],
            "objective_heuristic": (r["comparison"] or {}).get("heuristic") and r["comparison"]["heuristic"]["objective"],
            "wall_time_s": round(wall, 2),
            "timings_s": r["timings_s"],
            "process_rss_mb": round(rss_mb, 1),
            "time_limit_s": args.time_limit,
        }
        rows.append(row)
        print(json.dumps(row, ensure_ascii=False), flush=True)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "measured_at": date.today().isoformat(),
        "machine": {"platform": platform.platform(), "python": sys.version.split()[0],
                    "cpu_count": psutil.cpu_count(logical=True)},
        "instances": "random, seeded (1000 + employees), horizon 42 days, see benchmark.py",
        "rows": rows,
    }, ensure_ascii=False, indent=2), encoding="utf-8")
    print("wrote", OUT)


if __name__ == "__main__":
    main()
