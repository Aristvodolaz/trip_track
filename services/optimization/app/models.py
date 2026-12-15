"""Data contracts shared by the API, the solver, the forecast and the tests.

Time model: the plan lives on a grid of 30-minute slots. Slot 0 is 00:00 of
``horizon_start`` in the organisation timezone. Employees declare a UTC offset and
their working windows are mapped onto the organisation grid. Offsets and window
boundaries must be multiples of 30 minutes (validated below).
"""

from __future__ import annotations

from datetime import date, datetime
from enum import Enum

from pydantic import BaseModel, ConfigDict, Field, model_validator

SLOT_MINUTES = 30
SLOTS_PER_HOUR = 60 // SLOT_MINUTES
SLOTS_PER_DAY = 24 * SLOTS_PER_HOUR

PRIORITY_FACTOR: dict[str, float] = {"CRITICAL": 4.0, "HIGH": 3.0, "MEDIUM": 2.0, "LOW": 1.0}


class Base(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Strategy(str, Enum):
    EDD = "EARLIEST_DEADLINE_FIRST"
    BUSINESS_VALUE = "BUSINESS_VALUE_FIRST"
    SPT = "SHORTEST_PROCESSING_TIME"
    BALANCED_WORKLOAD = "BALANCED_WORKLOAD"
    MIN_TARDINESS = "MINIMUM_TARDINESS"
    MAX_THROUGHPUT = "MAXIMUM_THROUGHPUT"
    BALANCED = "BALANCED"


class PlanningMode(str, Enum):
    POOLED = "POOLED"  # all employees are interchangeable (default)
    SPECIALIZED = "SPECIALIZED"  # required skills restrict eligible assignees


class DeadlineType(str, Enum):
    HARD = "HARD"
    SOFT = "SOFT"  # desirable deadline
    NONE = "NONE"  # no mandatory date
    INTERNAL_SLA = "INTERNAL_SLA"


class Priority(str, Enum):
    CRITICAL = "CRITICAL"
    HIGH = "HIGH"
    MEDIUM = "MEDIUM"
    LOW = "LOW"


class TaskStatus(str, Enum):
    BACKLOG = "BACKLOG"
    READY = "READY"
    PLANNED = "PLANNED"
    IN_PROGRESS = "IN_PROGRESS"
    BLOCKED = "BLOCKED"
    REVIEW = "REVIEW"
    DONE = "DONE"
    CANCELLED = "CANCELLED"


CLOSED_STATUSES = {TaskStatus.DONE, TaskStatus.CANCELLED}


def _check_grid(value: int, field: str) -> None:
    if value % SLOT_MINUTES != 0:
        raise ValueError(f"{field} must be a multiple of {SLOT_MINUTES} minutes, got {value}")


class Absence(Base):
    start: date
    end: date  # inclusive

    @model_validator(mode="after")
    def _order(self) -> "Absence":
        if self.end < self.start:
            raise ValueError("absence end must not be before start")
        return self


class Meeting(Base):
    """Recurring fixed activity in the employee's local time."""

    weekdays: list[int] = Field(min_length=1)  # 0 = Monday
    start_minute: int = Field(ge=0, lt=24 * 60)
    duration_minutes: int = Field(gt=0, le=24 * 60)

    @model_validator(mode="after")
    def _grid(self) -> "Meeting":
        _check_grid(self.start_minute, "meeting.start_minute")
        _check_grid(self.duration_minutes, "meeting.duration_minutes")
        if any(d < 0 or d > 6 for d in self.weekdays):
            raise ValueError("weekdays must be in 0..6")
        return self


class Employee(Base):
    id: str = Field(min_length=1)
    name: str = ""
    department: str = ""
    role: str = ""
    skills: dict[str, int] = Field(default_factory=dict)  # skill -> level 1..5
    focus_factor: float = Field(default=0.8, gt=0, le=1)
    work_start_minute: int = 9 * 60
    work_end_minute: int = 18 * 60
    working_weekdays: list[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4])
    utc_offset_minutes: int = 0
    max_wip: int = Field(default=3, ge=1)
    meetings: list[Meeting] = Field(default_factory=list)
    absences: list[Absence] = Field(default_factory=list)
    available_for_project_tasks: bool = True

    @model_validator(mode="after")
    def _grid(self) -> "Employee":
        _check_grid(self.work_start_minute, "work_start_minute")
        _check_grid(self.work_end_minute, "work_end_minute")
        _check_grid(self.utc_offset_minutes, "utc_offset_minutes")
        if self.work_end_minute <= self.work_start_minute:
            raise ValueError("work_end_minute must be after work_start_minute")
        if any(d < 0 or d > 6 for d in self.working_weekdays):
            raise ValueError("working_weekdays must be in 0..6")
        if any(not 1 <= lvl <= 5 for lvl in self.skills.values()):
            raise ValueError("skill levels must be in 1..5")
        return self


class FixedAssignment(Base):
    """A manually fixed or previously published start of a task."""

    employee_id: str
    start: datetime  # organisation-local naive datetime


class Task(Base):
    id: str = Field(min_length=1)
    title: str = ""
    project: str = "DEFAULT"
    customer: str = ""
    task_type: str = "GENERAL"
    category: str = ""
    status: TaskStatus = TaskStatus.BACKLOG
    priority: Priority = Priority.MEDIUM
    business_value: int = Field(default=5, ge=1, le=10)
    complexity: int = Field(default=3, ge=1, le=5)
    priority_override: int | None = Field(default=None, ge=0, le=100)
    estimate_hours: float | None = Field(default=None, ge=0)
    remaining_hours: float | None = Field(default=None, ge=0)
    optimistic_hours: float | None = Field(default=None, ge=0)
    pessimistic_hours: float | None = Field(default=None, ge=0)
    required_skills: dict[str, int] = Field(default_factory=dict)
    depends_on: list[str] = Field(default_factory=list)
    deadline: date | None = None
    deadline_type: DeadlineType = DeadlineType.NONE
    earliest_start: date | None = None
    created_at: date | None = None
    current_assignee: str | None = None
    pinned_employee: str | None = None  # задача закреплена за этим сотрудником (код); расчёт ставит её только ему
    fixed: FixedAssignment | None = None  # manually locked assignment
    planned: FixedAssignment | None = None  # previously published assignment (freeze applies)

    @model_validator(mode="after")
    def _consistency(self) -> "Task":
        if self.deadline_type != DeadlineType.NONE and self.deadline is None:
            raise ValueError(f"task {self.id}: deadline_type {self.deadline_type.value} requires a deadline")
        if self.id in self.depends_on:
            raise ValueError(f"task {self.id} depends on itself")
        return self


class Weights(Base):
    tardiness: float = Field(default=0.3, ge=0)
    completion: float = Field(default=0.2, ge=0)
    makespan: float = Field(default=0.1, ge=0)
    change: float = Field(default=0.1, ge=0)
    balance: float = Field(default=0.15, ge=0)
    wip: float = Field(default=0.15, ge=0)


class PlanningSettings(Base):
    strategy: Strategy = Strategy.BALANCED
    mode: PlanningMode = PlanningMode.POOLED
    horizon_start: date
    horizon_days: int = Field(default=28, ge=1, le=366)
    org_utc_offset_minutes: int = 0
    holidays: list[date] = Field(default_factory=list)
    time_limit_seconds: float = Field(default=10.0, gt=0, le=600)
    workers: int = Field(default=8, ge=1, le=32)
    weights: Weights | None = None  # None -> strategy preset
    freeze_until: date | None = None  # planned assignments starting before this date are frozen
    hard_deadlines: bool = True  # HARD deadlines become constraints; otherwise penalties
    simulation_runs: int = Field(default=1000, ge=10, le=10000)
    seed: int = 42
    confidence_level: float = Field(default=0.8, gt=0.5, lt=1.0)
    uncertainty_pessimistic: float = Field(default=0.5, ge=0, le=5)  # cold start: P = M * (1 + u)
    optimistic_factor: float = Field(default=0.8, gt=0, le=1)  # cold start: O = M * f
    block_probability: float = Field(default=0.05, ge=0, le=1)

    @model_validator(mode="after")
    def _offset(self) -> "PlanningSettings":
        _check_grid(self.org_utc_offset_minutes, "org_utc_offset_minutes")
        return self


class HistoricalTask(Base):
    id: str
    estimate_hours: float = Field(gt=0)
    actual_hours: float = Field(ge=0)
    task_type: str = "GENERAL"
    complexity: int = Field(default=3, ge=1, le=5)


class PlanningInput(Base):
    settings: PlanningSettings
    employees: list[Employee] = Field(default_factory=list)
    tasks: list[Task] = Field(default_factory=list)
    history: list[HistoricalTask] = Field(default_factory=list)
    synthetic: bool = False  # marks demo data; surfaced in results

    @model_validator(mode="after")
    def _unique(self) -> "PlanningInput":
        emp_ids = [e.id for e in self.employees]
        task_ids = [t.id for t in self.tasks]
        if len(set(emp_ids)) != len(emp_ids):
            raise ValueError("employee ids must be unique")
        if len(set(task_ids)) != len(task_ids):
            raise ValueError("task ids must be unique")
        return self
