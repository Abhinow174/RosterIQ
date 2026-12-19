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


STRATEGIES = {"maximum_coverage", "fair_scheduling", "employee_preferences", "minimum_disruption"}


def solve_model(data, best_effort=False, time_limit=20,
                strategy="maximum_coverage", baseline_entries=None):
    if strategy not in STRATEGIES:
        raise ValueError("Unknown scheduling strategy")
    if strategy == "minimum_disruption" and not baseline_entries:
        raise ValueError("Minimum disruption requires an existing roster")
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
    preference_penalties = []
    preference_bound = 0
    workday_totals = defaultdict(int)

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

            workday_totals[eid] += len(available) - quota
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
            preference_penalties.append(weight * work[eid, day])
        else:
            preference_penalties.append(
                weight * (1 - work[eid, day])
            )

        preference_bound += weight

    # The legacy objective remains the default. Alternative objectives use
    # lexicographic integer weights: a one-unit improvement to the priority
    # objective outweighs every possible change to its secondary objective.
    secondary = sum(penalties) + sum(preference_penalties)
    secondary_bound = penalty_upper_bound + preference_bound
    objective = secondary
    objective_bound = secondary_bound

    if strategy == "employee_preferences":
        objective = (penalty_upper_bound + 1) * sum(preference_penalties) + sum(penalties)
        objective_bound = (penalty_upper_bound + 1) * preference_bound + penalty_upper_bound

    elif strategy == "fair_scheduling":
        # Capacity-normalised monthly load, not raw assignment count:
        # employees with different daily limits or approved leave are comparable.
        utilizations = []
        weekend_offs = []
        for eid, employee in employees.items():
            capacity = employee["daily_capacity"] * workday_totals[eid]
            if capacity <= 0:
                continue
            monthly_load = sum(
                expr for day in days for expr in employee_allocations.get((eid, day), ())
            )
            utilization = model.new_int_var(0, 100, f"utilization_{eid}")
            # floor(100 * monthly_load / capacity), with a constant denominator.
            model.add(capacity * utilization <= 100 * monthly_load)
            model.add(100 * monthly_load <= capacity * utilization + capacity - 1)
            utilizations.append(utilization)

            weekends = [day for day in days if day.weekday() >= 5
                        and (eid, day) not in ctx["unavailable"]]
            if weekends:
                count = model.new_int_var(0, len(weekends), f"weekend_offs_{eid}")
                model.add(count == sum(1 - work[eid, day] for day in weekends))
                weekend_offs.append(count)

        def spread(values, limit, name):
            if len(values) < 2:
                return 0
            high = model.new_int_var(0, limit, f"{name}_max")
            low = model.new_int_var(0, limit, f"{name}_min")
            model.add_max_equality(high, values)
            model.add_min_equality(low, values)
            return high - low

        weekend_limit = sum(day.weekday() >= 5 for day in days)
        # One weekend-off difference has the weight of 10 utilisation points.
        fairness = spread(utilizations, 100, "load") + 10 * spread(weekend_offs, weekend_limit, "weekend")
        weight = secondary_bound + 1
        objective = weight * fairness + secondary
        objective_bound = weight * (100 + 10 * weekend_limit) + secondary_bound

    elif strategy == "minimum_disruption":
        old_status = {}
        old_allocations = set()
        day_set = set(days)
        for entry in baseline_entries:
            eid = entry["employee_id"]
            day = date.fromisoformat(entry["work_date"])
            if eid not in employees or day not in day_set:
                continue
            old_status[eid, day] = entry["status"]
            old_allocations.update(
                (eid, a["brand_process_id"], day) for a in entry.get("allocations", [])
            )
        if not old_status:
            raise ValueError("Baseline must include employees and dates from this month's roster")
        changes = []
        for key, variable in work.items():
            previous = old_status.get(key)
            if key not in ctx["unavailable"] and previous in {"working", "weekly_off"}:
                changes.append(1 - variable if previous == "working" else variable)
                model.add_hint(variable, int(previous == "working"))
        for key, variable in allocations.items():
            previously_assigned = key in old_allocations
            changes.append(1 - variable if previously_assigned else variable)
            model.add_hint(variable, int(previously_assigned))
        # Removed employees, newly mandatory absences and no-longer-eligible
        # allocations may force changes independently of the decision variables.
        weight = secondary_bound + 1
        objective = weight * sum(changes) + secondary
        objective_bound = weight * len(changes) + secondary_bound

    # An extra uncovered staff slot is always worse than any secondary score.
    # As with the original solver, FEASIBLE means an incumbent, not proof of
    # objective optimality (including coverage in the fallback model).
    coverage_weight = objective_bound + 1
    model.minimize(coverage_weight * sum(shortages) + objective)

    solver = cp_model.CpSolver()

    solver.parameters.max_time_in_seconds = time_limit
    solver.parameters.num_search_workers = max(1, min(8, int(os.getenv("ROSTER_SOLVER_WORKERS", "8"))))
    solver.parameters.random_seed = 42

    status = solver.solve(model)

    result = {
        "solver_status": solver.status_name(status),
        "strategy": strategy,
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


def generate_roster(data, time_limit=20, strategy="maximum_coverage", baseline_entries=None):
    strict = solve_model(
        data,
        best_effort=False,
        time_limit=time_limit,
        strategy=strategy,
        baseline_entries=baseline_entries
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
        time_limit=time_limit,
        strategy=strategy,
        baseline_entries=baseline_entries
    )

    fallback["strict_solver_status"] = strict["solver_status"]

    fallback["solve_time_seconds"] += strict["solve_time_seconds"]

    return fallback
