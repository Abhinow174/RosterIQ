import os
from collections import defaultdict
from datetime import date
from time import perf_counter

from ortools.sat.python import cp_model

from rosteriq.scheduling.constraints import (
    prepare,
    weekly_off_quota
)

from rosteriq.scheduling.validator import validate_roster


def solve_model(data, best_effort=False, time_limit=20):
    started = perf_counter()
    ctx = prepare(data)

    model = cp_model.CpModel()

    employees = ctx["employees"]
    days = ctx["days"]

    work = {}
    allocations = {}
    employee_allocations = defaultdict(list)
    penalties = []
    penalty_upper_bound = 0
    shortages = []

    # Employee working-day variables
    for eid in employees:
        for day in days:
            work[eid, day] = model.new_bool_var(
                f"work_{eid}_{day}"
            )

            if (eid, day) in ctx["unavailable"]:
                model.add(work[eid, day] == 0)

    # Mandatory weekly offs
    for eid, employee in employees.items():
        for week in ctx["weeks"].values():
            available = [
                d for d in week
                if (eid, d) not in ctx["unavailable"]
            ]

            quota = weekly_off_quota(
                employee, week, available
            )

            model.add(
                sum(work[eid, d] for d in available)
                == len(available) - quota
            )

    # Process coverage and eligible allocations
    for (pid, day), required in ctx["requirements"].items():
        if required == 0:
            continue

        bp = ctx["brand_processes"][pid]
        brand = ctx["brands"][bp["brand_id"]]

        candidates = []

        for eid, assignment in ctx["eligible"][pid].items():
            if (eid, day) in ctx["unavailable"]:
                continue

            if bp["workload_units"] > employees[eid]["daily_capacity"]:
                continue

            variable = model.new_bool_var(
                f"allocation_{eid}_{pid}_{day}"
            )

            allocations[eid, pid, day] = variable
            candidates.append(variable)

            employee_allocations[eid, day].append(
                bp["workload_units"] * variable
            )

            model.add(variable <= work[eid, day])

            # Prefer primary, proficient, same-pod staff
            cost = 0

            if assignment["assignment_type"] == "backup":
                cost += 10

            if employees[eid]["pod_id"] != brand["pod_id"]:
                cost += 5

            cost += 5 - assignment["proficiency"]

            if cost:
                penalties.append(cost * variable)
                penalty_upper_bound += cost

        if best_effort:
            shortage = model.new_int_var(
                0, required,
                f"shortage_{pid}_{day}"
            )

            model.add(
                sum(candidates) + shortage == required
            )

            shortages.append(shortage)

        else:
            model.add(sum(candidates) == required)

    # Daily workload must fit employee capacity
    for (eid, day), variables in employee_allocations.items():
        model.add(
            sum(variables)
            <= employees[eid]["daily_capacity"] * work[eid, day]
        )

    # Employee scheduling preferences
    for pref in data["preferences"]:
        eid = pref["employee_id"]
        day = date.fromisoformat(pref["preferred_date"])

        if (eid, day) not in work:
            continue

        weight = 4 * pref["priority"]

        if pref["preference_type"] == "prefer_off":
            penalties.append(weight * work[eid, day])
        else:
            penalties.append(
                weight * (1 - work[eid, day])
            )

        penalty_upper_bound += weight

    # Coverage has absolute priority in best-effort mode
    coverage_weight = penalty_upper_bound + 1

    model.minimize(
        coverage_weight * sum(shortages)
        + sum(penalties)
    )

    solver = cp_model.CpSolver()

    solver.parameters.max_time_in_seconds = time_limit
    solver.parameters.num_search_workers = max(1, min(8, int(os.getenv("ROSTER_SOLVER_WORKERS", "8"))))
    solver.parameters.random_seed = 42

    status = solver.solve(model)

    result = {
        "solver_status": solver.status_name(status),
        "mode": "best_effort" if best_effort else "strict",
        "solve_time_seconds": round(
            perf_counter() - started, 3
        ),
        "objective_value": None,
        "entries": [],
        "validation": None
    }

    if status not in (
        cp_model.OPTIMAL,
        cp_model.FEASIBLE
    ):
        return result

    result["objective_value"] = solver.objective_value

    assigned = defaultdict(list)

    for (eid, pid, day), variable in allocations.items():
        if solver.value(variable):
            assigned[eid, day].append({
                "brand_process_id": pid,
                "workload_units": ctx[
                    "brand_processes"
                ][pid]["workload_units"],
                "is_backup": ctx["eligible"][pid][eid][
                    "assignment_type"
                ] == "backup"
            })

    for eid in employees:
        for day in days:

            if (eid, day) in ctx["unavailable"]:
                day_status = ctx["unavailable"][eid, day]

            elif solver.value(work[eid, day]):
                day_status = "working"

            else:
                day_status = "weekly_off"

            result["entries"].append({
                "employee_id": eid,
                "work_date": str(day),
                "status": day_status,
                "allocations": assigned[eid, day]
            })

    result["validation"] = validate_roster(
        data, result["entries"]
    )

    return result


def generate_roster(data, time_limit=20):
    strict = solve_model(
        data,
        best_effort=False,
        time_limit=time_limit
    )

    if strict["solver_status"] in {
        "OPTIMAL", "FEASIBLE"
    }:
        return strict

    if strict["solver_status"] == "MODEL_INVALID":
        return strict

    fallback = solve_model(
        data,
        best_effort=True,
        time_limit=time_limit
    )

    fallback["strict_solver_status"] = strict["solver_status"]

    fallback["solve_time_seconds"] += strict["solve_time_seconds"]

    return fallback
