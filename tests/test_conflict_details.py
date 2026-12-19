from copy import deepcopy
from rosteriq.scheduling.validator import validate_roster
from test_scheduling import fixture, solve


def test_coverage_repair_has_exact_location_capacity_and_units():
    data = fixture()
    entries = deepcopy(solve(data)["entries"])
    item = next(e for e in entries if e["allocations"])
    allocation = item["allocations"].pop()
    result = validate_roster(data, entries)
    gap = next(g for g in result["coverage_gaps"] if g["date"] == item["work_date"])
    assert gap["brand_process_id"] == allocation["brand_process_id"]
    assert gap["workload_units"] == allocation["workload_units"]
    candidate = next(c for c in gap["backup_candidates"] if c["employee_id"] == item["employee_id"])
    assert candidate["remaining_capacity"] >= gap["workload_units"]
    item["allocations"].append(allocation)
    assert validate_roster(data, entries)["is_valid"]


def test_weekly_off_excess_has_specific_date_and_safe_option():
    data = fixture(2)
    entries = deepcopy(solve(data)["entries"])
    item = next(e for e in entries if e["status"] == "working")
    item["status"], item["allocations"] = "weekly_off", []
    conflict = next(v for v in validate_roster(data, entries)["hard_violations"]
                    if v["type"] == "weekly_off" and v["employee_id"] == item["employee_id"])
    assert conflict["employee_name"]
    assert conflict["expected"] == 1 and conflict["actual"] == 2
    assert conflict["week_start"] == "2027-01-04" and conflict["week_end"] == "2027-01-10"
    assert any(o["date"] == item["work_date"] and o["new_status"] == "working" for o in conflict["repair_options"])


def test_missing_weekly_off_has_safe_status_candidate():
    data = fixture(2)
    entries = deepcopy(solve(data)["entries"])
    item = next(e for e in entries if e["status"] == "weekly_off")
    item["status"] = "working"
    result = validate_roster(data, entries)
    conflict = next(v for v in result["hard_violations"] if v["type"] == "weekly_off" and v["employee_id"] == item["employee_id"])
    assert conflict["actual"] == 0
    assert any(o["date"] == item["work_date"] and o["new_status"] == "weekly_off" for o in conflict["repair_options"])
    item["status"] = "weekly_off"
    assert validate_roster(data, entries)["is_valid"]


def test_unqualified_allocation_reports_exact_process_and_day():
    data = fixture(2)
    entries = deepcopy(solve(data)["entries"])
    item = next(e for e in entries if e["allocations"])
    pid = item["allocations"][0]["brand_process_id"]
    data["assignments"] = [a for a in data["assignments"] if a["employee_id"] != item["employee_id"]]
    conflict = next(v for v in validate_roster(data, entries)["hard_violations"] if v["type"] == "eligibility")
    assert conflict["employee_name"] and conflict["date"]
    assert conflict["brand_process_id"] == pid
    assert conflict["brand"] and conflict["process"]
