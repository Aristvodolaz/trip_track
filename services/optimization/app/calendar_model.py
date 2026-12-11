"""Availability (calendar) model.

Available Capacity = (Scheduled Working Time - Fixed Unavailable Time) x Focus Factor.

Fixed unavailable time (meetings, absences, holidays) is removed from the working
mask exactly once: availability = working AND NOT blocked. The breakdown reports the
same numbers, so nothing is subtracted twice.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

import numpy as np

from .models import SLOT_MINUTES, SLOTS_PER_DAY, SLOTS_PER_HOUR, Employee, PlanningSettings


def need_slots(hours: float, focus: float) -> int:
    """Number of available 30-minute slots needed to deliver ``hours`` of effort.

    One available slot delivers ``0.5 * focus`` hours of effort.
    """
    if hours <= 0:
        return 0
    return max(1, math.ceil(round(hours * SLOTS_PER_HOUR / focus, 9)))


def slot_datetime(horizon_start: date, slot: int) -> datetime:
    return datetime.combine(horizon_start, time.min) + timedelta(minutes=SLOT_MINUTES * slot)


def datetime_slot(horizon_start: date, moment: datetime) -> int:
    delta = moment - datetime.combine(horizon_start, time.min)
    return math.floor(delta.total_seconds() / (SLOT_MINUTES * 60))


def date_slot(horizon_start: date, day: date) -> int:
    """First slot of ``day`` (may be negative when the day precedes the horizon)."""
    return (day - horizon_start).days * SLOTS_PER_DAY


def _daterange(start: date, end: date) -> list[date]:
    return [start + timedelta(days=i) for i in range((end - start).days + 1)]


def _mark(arr: np.ndarray, lo: int, hi: int) -> None:
    lo = max(lo, 0)
    hi = min(hi, arr.shape[0])
    if lo < hi:
        arr[lo:hi] = True


@dataclass(frozen=True)
class CalendarBreakdown:
    scheduled_hours: float  # working hours by the employee's schedule
    fixed_unavailable_hours: float  # meetings inside working hours
    available_hours: float  # working hours left after fixed activities
    focus_factor: float
    capacity_hours: float  # available_hours x focus_factor

    def as_dict(self) -> dict[str, float]:
        return {
            "scheduled_hours": round(self.scheduled_hours, 2),
            "fixed_unavailable_hours": round(self.fixed_unavailable_hours, 2),
            "available_hours": round(self.available_hours, 2),
            "focus_factor": self.focus_factor,
            "capacity_hours": round(self.capacity_hours, 2),
        }


def build_availability(emp: Employee, settings: PlanningSettings, n_days: int) -> tuple[np.ndarray, CalendarBreakdown]:
    """Boolean mask over ``n_days * 48`` organisation slots: True = employee can work."""
    horizon = n_days * SLOTS_PER_DAY
    working = np.zeros(horizon, dtype=bool)
    meetings = np.zeros(horizon, dtype=bool)
    # local minute m of the employee corresponds to organisation minute m - shift
    shift = emp.utc_offset_minutes - settings.org_utc_offset_minutes
    off_days: set[date] = set(settings.holidays)
    for absence in emp.absences:
        off_days.update(_daterange(absence.start, absence.end))

    for d in range(n_days):
        day = settings.horizon_start + timedelta(days=d)
        base = d * SLOTS_PER_DAY
        if day.weekday() in emp.working_weekdays and day not in off_days:
            lo = base + (emp.work_start_minute - shift) // SLOT_MINUTES
            hi = base + (emp.work_end_minute - shift) // SLOT_MINUTES
            _mark(working, lo, hi)
        for meeting in emp.meetings:
            if day.weekday() in meeting.weekdays:
                lo = base + (meeting.start_minute - shift) // SLOT_MINUTES
                _mark(meetings, lo, lo + meeting.duration_minutes // SLOT_MINUTES)

    available = working & ~meetings
    slot_h = 1 / SLOTS_PER_HOUR
    breakdown = CalendarBreakdown(
        scheduled_hours=float(working.sum()) * slot_h,
        fixed_unavailable_hours=float((working & meetings).sum()) * slot_h,
        available_hours=float(available.sum()) * slot_h,
        focus_factor=emp.focus_factor,
        capacity_hours=float(available.sum()) * slot_h * emp.focus_factor,
    )
    return available, breakdown
