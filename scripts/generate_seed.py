"""Generates the reproducible SYNTHETIC demo datasets.

    python scripts/generate_seed.py

Writes database/seed/demo-no-history.json and database/seed/demo-with-history.json.
Every record is synthetic. The top-level flag ``synthetic`` is true, and the organisation
name says so. Nothing here describes a real person, client or project.
"""

from __future__ import annotations

import json
import random
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "database" / "seed"
SEED = 20261211
HORIZON_START = date(2026, 12, 14)
HORIZON_DAYS = 42
SKILLS = ["SQL", "BPMN", "UX-исследования", "Регламенты", "API-спецификации", "Excel/BI"]
PROJECTS = [
    "CRM-модернизация",
    "Отчётность ЦБ",
    "Интеграция с ERP",
    "Мобильное приложение",
    "Аналитика продаж",
]
TASK_TYPES = ["ANALYSIS", "SPECIFICATION", "MODELING", "DATA_QUALITY", "DOCUMENTATION"]


def employees(rng: random.Random) -> list[dict]:
    out = []
    for i in range(1, 14):
        skills = {s: rng.randint(1, 4) for s in rng.sample(SKILLS, rng.randint(2, 4))}
        emp: dict = {
            "id": f"AN-{i:02d}",
            "name": f"Аналитик №{i}",
            "department": "Аналитический отдел",
            "role": "Бизнес-аналитик",
            "skills": skills,
            "focus_factor": rng.choice([0.75, 0.8, 0.85]),
            "work_start_minute": 540,
            "work_end_minute": 1080,
            "working_weekdays": [0, 1, 2, 3, 4],
            "utc_offset_minutes": 180,
            "max_wip": 3,
            "meetings": [{"weekdays": [0, 1, 2, 3, 4], "start_minute": 600, "duration_minutes": 30}],
            "absences": [],
        }
        if i % 3 == 0:  # daily standup plus a weekly one-hour review
            emp["meetings"].append({"weekdays": [2], "start_minute": 840, "duration_minutes": 60})
        if i == 4:  # part-time employee
            emp["work_end_minute"] = 780
            emp["focus_factor"] = 0.9
        if i == 7:  # one-week vacation inside the horizon
            emp["absences"].append({"start": "2026-12-21", "end": "2026-12-25"})
        if i == 9:  # employee in another time zone (UTC+5)
            emp["utc_offset_minutes"] = 300
        if i == 13:  # one-week sick leave inside the horizon
            emp["absences"].append({"start": "2026-12-28", "end": "2027-01-02"})
        out.append(emp)
    return out


def tasks(rng: random.Random) -> list[dict]:
    out = []
    for i in range(1, 51):
        tid = f"TASK-{i:03d}"
        status = "IN_PROGRESS" if i <= 5 else ("READY" if i <= 15 else "BACKLOG")
        est = round(rng.choice([4, 6, 8, 10, 12, 16, 20, 24, 32, 40]) * rng.uniform(0.9, 1.1), 1)
        task: dict = {
            "id": tid,
            "title": f"Задача аналитики {i}",
            "project": PROJECTS[(i - 1) % len(PROJECTS)],
            "customer": f"Заказчик {(i - 1) % 5 + 1} (синтетический)",
            "task_type": TASK_TYPES[i % len(TASK_TYPES)],
            "status": status,
            "priority": rng.choices(["CRITICAL", "HIGH", "MEDIUM", "LOW"], weights=[1, 3, 4, 2])[0],
            "business_value": rng.randint(2, 10),
            "complexity": rng.randint(1, 5),
            "estimate_hours": est,
            "remaining_hours": round(est * rng.uniform(0.3, 0.8), 1) if status == "IN_PROGRESS" else est,
            "required_skills": {rng.choice(SKILLS): rng.randint(1, 3)} if rng.random() < 0.4 else {},
            "depends_on": [],
            "created_at": (HORIZON_START - timedelta(days=rng.randint(0, 40))).isoformat(),
        }
        # dependencies only on earlier tasks: the graph is acyclic by construction
        if i > 6 and rng.random() < 0.35:
            task["depends_on"] = sorted({f"TASK-{rng.randint(1, i - 1):03d}" for _ in range(rng.randint(1, 2))})
        # deadlines: a mix of HARD, SOFT, INTERNAL_SLA and none
        kind = rng.choices(["HARD", "SOFT", "INTERNAL_SLA", "NONE"], weights=[3, 4, 2, 4])[0]
        if kind != "NONE":
            task["deadline"] = (HORIZON_START + timedelta(days=rng.randint(21, 60))).isoformat()
            task["deadline_type"] = kind
        else:
            task["deadline_type"] = "NONE"
        if status == "IN_PROGRESS":
            task["current_assignee"] = f"AN-{rng.randint(1, 13):02d}"
        if i == 50:  # no estimate: the service must say so, not hide it
            task["estimate_hours"] = None
            task["remaining_hours"] = None
        out.append(task)
    return out


def history(rng: random.Random) -> list[dict]:
    out = []
    for i in range(1, 61):
        est = round(rng.choice([4, 6, 8, 12, 16, 24]) * rng.uniform(0.9, 1.1), 1)
        ratio = rng.lognormvariate(0.12, 0.28)  # synthetic actual/estimate ratio
        out.append({
            "id": f"HIST-{i:03d}",
            "estimate_hours": est,
            "actual_hours": round(est * ratio, 1),
            "task_type": TASK_TYPES[i % len(TASK_TYPES)],
            "complexity": rng.randint(1, 5),
        })
    return out


def build(mode: str) -> dict:
    rng = random.Random(SEED)
    emps = employees(rng)
    tks = tasks(rng)
    hist = history(rng) if mode == "with-history" else []
    return {
        "synthetic": True,
        "_notice": "СИНТЕТИЧЕСКИЕ ДАННЫЕ ДЛЯ ДЕМОНСТРАЦИИ. Не относятся к реальным людям, клиентам или проектам.",
        "organization": "Демо-организация (синтетическая)",
        "mode": mode,
        "settings": {
            "strategy": "BALANCED",
            "mode": "POOLED",
            "horizon_start": HORIZON_START.isoformat(),
            "horizon_days": HORIZON_DAYS,
            "org_utc_offset_minutes": 180,
            "holidays": ["2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04",
                         "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08"],
            "time_limit_seconds": 30,
            "workers": 8,
            "simulation_runs": 1000,
            "seed": 42,
            "confidence_level": 0.8,
            "uncertainty_pessimistic": 0.5,
            "optimistic_factor": 0.8,
            "block_probability": 0.05,
        },
        "employees": emps,
        "tasks": tks,
        "history": hist,
    }


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for mode, name in [("no-history", "demo-no-history.json"), ("with-history", "demo-with-history.json")]:
        data = build(mode)
        (OUT / name).write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"wrote {OUT / name}: {len(data['employees'])} employees, {len(data['tasks'])} tasks, "
              f"{len(data['history'])} history records")


if __name__ == "__main__":
    main()
