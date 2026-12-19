import json
from pathlib import Path
from collections import Counter

from rosteriq.services.data_service import data_service
from rosteriq.scheduling.solver import generate_roster

print("Loading January 2027 scheduling data...")

data = data_service.get_month_data(2027, 1)

print("Employees:", len(data["employees"]))
print("Brands:", len(data["brands"]))
print("Assignments:", len(data["assignments"]))

print("\nRunning CP-SAT optimisation...")

result = generate_roster(
    data,
    time_limit=20
)

print("\n===== SOLVER RESULTS =====")

print("Status:", result["solver_status"])
print("Mode:", result["mode"])
print("Execution time:", result["solve_time_seconds"])
print("Generated entries:", len(result["entries"]))

if result["validation"]:
    validation = result["validation"]

    print("\n===== VALIDATION RESULTS =====")

    print("Valid roster:", validation["is_valid"])
    print("Coverage:", validation["coverage_percentage"], "%")

    print(
        "Coverage gaps:",
        len(validation["coverage_gaps"])
    )

    print(
        "Other hard violations:",
        len(validation["hard_violations"])
    )

    print("\n===== EMPLOYEE STATUS TOTALS =====")

    statuses = Counter(
        entry["status"]
        for entry in result["entries"]
    )

    for status, count in statuses.items():
        print(status, ":", count)

    print(
        "\nTotal allocations:",
        sum(
            len(entry["allocations"])
            for entry in result["entries"]
        )
    )

    if validation["coverage_gaps"]:
        print("\nSample coverage gaps:")

        for gap in validation["coverage_gaps"][:5]:
            print(gap["date"], "-", gap["message"])

    if validation["hard_violations"]:
        print("\nSample hard violations:")

        for violation in validation["hard_violations"][:5]:
            print(violation)

else:
    print("No schedule was returned.")

Path("debug_roster.json").write_text(
    json.dumps(result, indent=2)
)

print("\nDetailed result saved to debug_roster.json")
