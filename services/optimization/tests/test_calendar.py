from datetime import date, datetime

import numpy as np

from app.calendar_model import build_availability, need_slots
from app.models import Absence, Employee, Meeting, PlanningSettings

START = date(2026, 12, 14)  # Monday


def settings(days: int = 7, org_offset: int = 0) -> PlanningSettings:
    return PlanningSettings(horizon_start=START, horizon_days=days, org_utc_offset_minutes=org_offset)


def test_capacity_example_from_spec_8h_minus_2h_meetings_focus_08():
    # 8 working hours, 2 hours of meetings, focus factor 0.8 -> 4.8 productive hours
    emp = Employee(id="E", focus_factor=0.8, working_weekdays=[0], work_start_minute=9 * 60,
                   work_end_minute=17 * 60, meetings=[
        Meeting(weekdays=[0], start_minute=10 * 60, duration_minutes=120),
    ])
    _, b = build_availability(emp, settings(days=1), 1)
    assert b.scheduled_hours == 8.0
    assert b.fixed_unavailable_hours == 2.0
    assert b.available_hours == 6.0
    assert round(b.capacity_hours, 6) == 4.8


def test_no_double_subtraction_when_meeting_overlaps_absence():
    # the absence removes the whole day; the meeting on that day must not be subtracted again
    emp = Employee(id="E", working_weekdays=[0], absences=[Absence(start=START, end=START)], meetings=[
        Meeting(weekdays=[0], start_minute=10 * 60, duration_minutes=60),
    ])
    avail, b = build_availability(emp, settings(days=1), 1)
    assert not avail.any()
    assert b.available_hours == 0.0


def test_absence_range_blocks_every_day_inside_it():
    emp = Employee(id="E", absences=[Absence(start=date(2026, 12, 15), end=date(2026, 12, 18))])
    avail, _ = build_availability(emp, settings(days=7), 7)
    days_with_work = {d for d in range(7) if avail[d * 48:(d + 1) * 48].any()}
    # Mon-Fri schedule; 15-18 Dec (Tue-Fri) are absent; weekends are not working days
    assert days_with_work == {0}


def test_available_intervals_do_not_overlap_and_are_disjoint_runs():
    emp = Employee(id="E", meetings=[Meeting(weekdays=[0, 1, 2, 3, 4], start_minute=600, duration_minutes=60)])
    avail, _ = build_availability(emp, settings(days=7), 7)
    runs = []
    i = 0
    while i < len(avail):
        if avail[i]:
            j = i
            while j < len(avail) and avail[j]:
                j += 1
            runs.append((i, j))
            i = j
        else:
            i += 1
    for (a0, a1), (b0, b1) in zip(runs, runs[1:]):
        assert a1 <= b0, "available runs must not overlap"


def test_timezone_shift_maps_local_window_to_organisation_grid():
    # employee in UTC+3, organisation in UTC+0: local 09:00 is 06:00 in the organisation grid (slot 12)
    emp = Employee(id="E", utc_offset_minutes=180, working_weekdays=[0])
    avail, _ = build_availability(emp, settings(days=1, org_offset=0), 1)
    assert int(np.flatnonzero(avail)[0]) == 12


def test_need_slots_uses_focus_factor():
    assert need_slots(4, 1.0) == 8
    assert need_slots(4, 0.8) == 10
    assert need_slots(0, 0.8) == 0
    assert need_slots(0.1, 0.8) == 1


def test_datetime_round_trip():
    from app.calendar_model import datetime_slot, slot_datetime

    dt = datetime(2026, 12, 16, 13, 30)
    assert slot_datetime(START, datetime_slot(START, dt)) == dt
