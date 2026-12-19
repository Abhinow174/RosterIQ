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
        person = employees.get(details.get("employee_id"))
        if person:
            details.setdefault("employee_name", person["full_name"])
        requirement = bp.get(details.get("brand_process_id"))
        if requirement:
            details.setdefault("brand", ctx["brands"][requirement["brand_id"]]["name"])
            details.setdefault("process", ctx["processes"][requirement["process_id"]]["code"])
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
                "Unknown employee or date outside roster",
                employee_id=eid, date=str(day)
            )
            continue

        if key in entries_by_key:
            violation(
                "duplicate_entry",
                "Duplicate employee-date entry",
                employee_id=eid, date=str(day)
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
                "Unknown working status",
                employee_id=eid, date=str(day), actual_status=status
            )

        required_status = ctx["unavailable"].get(key)

        if required_status and status != required_status:
            violation(
                "availability",
                "Approved absence was not respected",
                employee_id=eid,
                date=str(day),
                expected_status=required_status,
                actual_status=status
            )

        if not required_status and status not in {
            "working", "weekly_off"
        }:
            violation(
                "unexpected_absence",
                "Absence has no approved record",
                employee_id=eid,
                date=str(day),
                actual_status=status
            )

        seen = set()

        for allocation in entry.get("allocations", []):
            pid = allocation["brand_process_id"]

            if pid not in bp:
                violation(
                    "invalid_allocation",
                    "Unknown brand-process",
                    employee_id=eid, date=str(day), brand_process_id=pid
                )
                continue

            if pid in seen:
                violation(
                    "duplicate_allocation",
                    "Duplicate process allocation",
                    employee_id=eid, date=str(day), brand_process_id=pid
                )
                continue

            seen.add(pid)

            if status != "working" or required_status:
                violation(
                    "working_on_off",
                    "Allocation on a non-working day",
                    employee_id=eid,
                    date=str(day),
                    brand_process_id=pid,
                    actual_status=status,
                    expected_status=required_status or status
                )
                continue

            if eid not in ctx["eligible"][pid]:
                violation(
                    "eligibility",
                    "Employee is not qualified for this process",
                    employee_id=eid,
                    date=str(day),
                    brand_process_id=pid
                )
                continue

            if ctx["requirements"].get((pid, day), 0) == 0:
                violation(
                    "closed_process",
                    "Allocation to a closed process",
                    employee_id=eid,
                    date=str(day),
                    brand_process_id=pid
                )
                continue

            expected_units = bp[pid]["workload_units"]

            if allocation["workload_units"] != expected_units:
                violation(
                    "workload_mismatch",
                    "Allocation workload does not match requirements",
                    employee_id=eid, date=str(day), brand_process_id=pid, expected=expected_units, actual=allocation["workload_units"]
                )

            coverage[(pid, day)].add(eid)
            workloads[key] += expected_units

        if workloads[key] > employees[eid]["daily_capacity"]:
            violation(
                "overload",
                "Employee daily capacity exceeded",
                employee_id=eid,
                date=str(day),
                expected=employees[eid]["daily_capacity"],
                actual=workloads[key]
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
                repair_options = []
                for d in available_days:
                    current = entries_by_key.get((eid, d))
                    if not current:
                        continue
                    allocations = current.get("allocations", [])
                    if actual > expected and current["status"] == "weekly_off":
                        repair_options.append({
                            "date": str(d), "new_status": "working",
                            "removed_allocations": 0,
                            "reason": "Convert this extra weekly off into an available working day. No work is assigned automatically."
                        })
                    elif actual < expected and current["status"] == "working":
                        safe = all(
                            len(coverage[(a["brand_process_id"], d)] - {eid})
                            >= ctx["requirements"].get((a["brand_process_id"], d), 0)
                            for a in allocations
                        )
                        if safe:
                            repair_options.append({
                                "date": str(d), "new_status": "weekly_off",
                                "removed_allocations": len(allocations),
                                "reason": "This day can become a weekly off without reducing covered staffing below the requirement."
                            })
                repair_options.sort(key=lambda option: (option["removed_allocations"], option["date"]))
                violation(
                    "weekly_off",
                    "Weekly-off quota was not satisfied",
                    employee_id=eid,
                    week_start=str(week[0]),
                    week_end=str(week[-1]),
                    expected=expected,
                    actual=actual,
                    repair_options=repair_options[:7]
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

            if (eid, day) in ctx["unavailable"]:
                blocked["approved_absence"] += 1
                continue

            if not entry or entry["status"] != "working":
                blocked["not_working"] += 1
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
            "workload_units": requirement["workload_units"],
            "message": (
                f"{brand['name']} requires {required} "
                f"staff for {process['code']}, "
                f"but only {actual} assigned."
            ),
            "backup_candidates": candidates[:5],
            "blocked_candidates": dict(blocked)
        })

    # Quality scores describe validated allocations, including best-effort
    # schedules. Do not score drafts with hard-rule errors as fair/optimal.
    quality = None
    if not violations:
        utilizations = []
        weekend_off_counts = []
        for eid, employee in employees.items():
            current = [(d, entries_by_key[(eid, d)]) for d in ctx["days"]]
            capacity = employee["daily_capacity"] * sum(e["status"] == "working" for _, e in current)
            if capacity > 0:
                utilizations.append(
                    100 * sum(workloads[(eid, d)] for d, _ in current) // capacity
                )
                weekend_days = [(d, e) for d, e in current
                                if d.weekday() >= 5 and (eid, d) not in ctx["unavailable"]]
                if weekend_days:
                    weekend_off_counts.append(sum(e["status"] == "weekly_off" for _, e in weekend_days))
        total_weight = satisfied_weight = 0
        for pref in data.get("preferences", []):
            key = (pref["employee_id"], date.fromisoformat(pref["preferred_date"]))
            entry = entries_by_key.get(key)
            if not entry:
                continue
            weight = pref["priority"]
            total_weight += weight
            wants_work = pref["preference_type"] != "prefer_off"
            if (entry["status"] == "working") == wants_work:
                satisfied_weight += weight
        allocations_count = sum(len(people) for people in coverage.values())
        backups_count = sum(
            ctx["eligible"][pid][eid]["assignment_type"] == "backup"
            for (pid, _), people in coverage.items() for eid in people
        )
        quality = {
            "utilization_spread": max(utilizations) - min(utilizations) if utilizations else None,
            "weekend_off_spread": max(weekend_off_counts) - min(weekend_off_counts) if weekend_off_counts else None,
            "preference_satisfaction": round(100 * satisfied_weight / total_weight, 2) if total_weight else None,
            "total_allocations": allocations_count,
            "backup_allocations": backups_count,
            "backup_percentage": round(100 * backups_count / allocations_count, 2) if allocations_count else None,
        }

    return {
        "quality": quality,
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
