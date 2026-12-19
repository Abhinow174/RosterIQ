from collections import defaultdict, Counter
from datetime import date

from rosteriq.scheduling.constraints import (
    prepare,
    weekly_off_quota
)


def validate_roster(data, entries):
    ctx = prepare(data)

    employees = ctx["employees"]
    bp = ctx["brand_processes"]

    violations = []
    gaps = []
    coverage = defaultdict(set)
    entries_by_key = {}
    workloads = defaultdict(int)

    def violation(kind, message, **details):
        violations.append({
            "type": kind,
            "message": message,
            **details
        })

    for entry in entries:
        eid = entry["employee_id"]
        day = date.fromisoformat(entry["work_date"])
        key = (eid, day)

        if eid not in employees or day not in ctx["days"]:
            violation(
                "invalid_entry",
                "Unknown employee or date outside roster"
            )
            continue

        if key in entries_by_key:
            violation(
                "duplicate_entry",
                "Duplicate employee-date entry"
            )
            continue

        entries_by_key[key] = entry
        status = entry["status"]

        if status not in {
            "working", "weekly_off",
            "leave", "comp_off",
            "unavailable", "holiday"
        }:
            violation(
                "invalid_status",
                "Unknown working status"
            )

        required_status = ctx["unavailable"].get(key)

        if required_status and status != required_status:
            violation(
                "availability",
                "Approved absence was not respected",
                employee_id=eid,
                date=str(day)
            )

        if not required_status and status not in {
            "working", "weekly_off"
        }:
            violation(
                "unexpected_absence",
                "Absence has no approved record",
                employee_id=eid,
                date=str(day)
            )

        seen = set()

        for allocation in entry.get("allocations", []):
            pid = allocation["brand_process_id"]

            if pid not in bp:
                violation(
                    "invalid_allocation",
                    "Unknown brand-process"
                )
                continue

            if pid in seen:
                violation(
                    "duplicate_allocation",
                    "Duplicate process allocation"
                )
                continue

            seen.add(pid)

            if status != "working" or required_status:
                violation(
                    "working_on_off",
                    "Allocation on a non-working day",
                    employee_id=eid,
                    date=str(day)
                )
                continue

            if eid not in ctx["eligible"][pid]:
                violation(
                    "eligibility",
                    "Employee is not qualified for this process",
                    employee_id=eid
                )
                continue

            if ctx["requirements"].get((pid, day), 0) == 0:
                violation(
                    "closed_process",
                    "Allocation to a closed process",
                    date=str(day)
                )
                continue

            expected_units = bp[pid]["workload_units"]

            if allocation["workload_units"] != expected_units:
                violation(
                    "workload_mismatch",
                    "Allocation workload does not match requirements"
                )

            coverage[(pid, day)].add(eid)
            workloads[key] += expected_units

        if workloads[key] > employees[eid]["daily_capacity"]:
            violation(
                "overload",
                "Employee daily capacity exceeded",
                employee_id=eid,
                date=str(day)
            )

    for eid, employee in employees.items():
        for day in ctx["days"]:
            if (eid, day) not in entries_by_key:
                violation(
                    "missing_entry",
                    "Employee-day entry missing",
                    employee_id=eid,
                    date=str(day)
                )

        for week in ctx["weeks"].values():
            available_days = [
                d for d in week
                if (eid, d) not in ctx["unavailable"]
            ]

            expected = weekly_off_quota(
                employee, week, available_days
            )

            actual = sum(
                entries_by_key.get(
                    (eid, d), {}
                ).get("status") == "weekly_off"
                for d in available_days
            )

            if actual != expected:
                violation(
                    "weekly_off",
                    "Weekly-off quota was not satisfied",
                    employee_id=eid,
                    week_start=str(week[0]),
                    expected=expected,
                    actual=actual
                )

    total_required = 0
    total_covered = 0

    for (pid, day), required in ctx["requirements"].items():
        if required == 0:
            continue

        actual = len(coverage[(pid, day)])

        total_required += required
        total_covered += min(actual, required)

        if actual >= required:
            continue

        requirement = bp[pid]
        brand = ctx["brands"][requirement["brand_id"]]
        process = ctx["processes"][requirement["process_id"]]

        candidates = []
        blocked = Counter()

        for eid, assignment in ctx["eligible"][pid].items():
            if eid in coverage[(pid, day)]:
                continue

            entry = entries_by_key.get((eid, day))

            if not entry or entry["status"] != "working":
                blocked["not_working"] += 1
                continue

            if (eid, day) in ctx["unavailable"]:
                blocked["approved_absence"] += 1
                continue

            remaining = (
                employees[eid]["daily_capacity"]
                - workloads[(eid, day)]
            )

            if remaining < requirement["workload_units"]:
                blocked["insufficient_capacity"] += 1
                continue

            candidates.append({
                "employee_id": eid,
                "name": employees[eid]["full_name"],
                "assignment_type": assignment["assignment_type"],
                "proficiency": assignment["proficiency"],
                "remaining_capacity": remaining
            })

        candidates.sort(
            key=lambda c: (
                c["assignment_type"] != "primary",
                -c["proficiency"],
                -c["remaining_capacity"]
            )
        )

        gaps.append({
            "type": "coverage_gap",
            "date": str(day),
            "brand_process_id": pid,
            "brand": brand["name"],
            "process": process["code"],
            "required": required,
            "actual": actual,
            "shortage": required - actual,
            "message": (
                f"{brand['name']} requires {required} "
                f"staff for {process['code']}, "
                f"but only {actual} assigned."
            ),
            "backup_candidates": candidates[:5],
            "blocked_candidates": dict(blocked)
        })

    return {
        "is_valid": not violations and not gaps,
        "coverage_percentage": round(
            100 * total_covered / total_required, 2
        ) if total_required else 100,
        "required_staff_slots": total_required,
        "covered_staff_slots": total_covered,
        "uncovered_staff_slots": (
            total_required - total_covered
        ),
        "hard_violations": violations,
        "coverage_gaps": gaps
    }
