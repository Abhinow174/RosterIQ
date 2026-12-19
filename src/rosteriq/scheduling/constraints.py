from datetime import date, timedelta
from collections import defaultdict
from math import ceil


def prepare(data):
    start = date.fromisoformat(data["start_date"])
    end = date.fromisoformat(data["end_date"])

    days = [
        start + timedelta(days=i)
        for i in range((end - start).days + 1)
    ]

    employees = {
        e["id"]: e
        for e in data["employees"]
        if e.get("is_active", True)
    }

    brands = {
        b["id"]: b
        for b in data["brands"]
        if b.get("is_active", True)
    }

    processes = {
        p["id"]: p
        for p in data["processes"]
    }

    brand_processes = {
        bp["id"]: bp
        for bp in data["brand_processes"]
        if bp.get("is_active", True)
        and bp["brand_id"] in brands
        and bp["process_id"] in processes
    }

    holidays = {
        date.fromisoformat(h["holiday_date"])
        for h in data["holidays"]
    }

    unavailable = {}

    for leave in data["leaves"]:
        if leave["status"] != "approved":
            continue

        first = date.fromisoformat(leave["start_date"])
        last = date.fromisoformat(leave["end_date"])

        status = {
            "comp_off": "comp_off",
            "unavailable": "unavailable"
        }.get(leave["leave_type"], "leave")

        for day in days:
            if first <= day <= last:
                unavailable[
                    (leave["employee_id"], day)
                ] = status

    eligible = defaultdict(dict)

    for assignment in data["assignments"]:
        eid = assignment["employee_id"]
        pid = assignment["brand_process_id"]

        if (
            assignment.get("is_active", True)
            and eid in employees
            and pid in brand_processes
        ):
            eligible[pid][eid] = assignment

    overrides = {
        (r["brand_process_id"], date.fromisoformat(r["work_date"])):
            r["minimum_staff"]
        for r in data.get("coverage_overrides", [])
    }

    requirements = {}

    for pid, bp in brand_processes.items():
        brand = brands[bp["brand_id"]]
        calendar = bp.get("operating_calendar") or brand["operating_calendar"]

        for day in days:
            closed = (
                calendar != "all_days"
                and day in holidays
            ) or (
                calendar == "sundays_holidays_off"
                and day.weekday() == 6
            )

            requirements[(pid, day)] = overrides.get(
                (pid, day),
                0 if closed else bp["minimum_staff"]
            )

    weeks = defaultdict(list)

    for day in days:
        iso = day.isocalendar()
        weeks[(iso.year, iso.week)].append(day)

    return {
        "days": days,
        "employees": employees,
        "brands": brands,
        "processes": processes,
        "brand_processes": brand_processes,
        "unavailable": unavailable,
        "eligible": eligible,
        "requirements": requirements,
        "weeks": weeks
    }


def weekly_off_quota(employee, week, available_days):
    quota = ceil(
        employee["weekly_offs"] * len(week) / 7
    )

    return min(quota, len(available_days))
