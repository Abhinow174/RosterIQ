"""Small deterministic, synthetic tests: no Supabase credentials or network."""
from copy import deepcopy
from datetime import date

from rosteriq.scheduling.constraints import prepare
from rosteriq.scheduling.solver import generate_roster
from rosteriq.scheduling.validator import validate_roster


def fixture(employee_count=2):
    employees = [
        {
            "id": f"e{i}", "full_name": f"Employee {i}",
            "pod_id": "pod1", "daily_capacity": 8, "weekly_offs": 1,
            "is_active": True,
        }
        for i in range(1, employee_count + 1)
    ]
    return {
        "year": 2027, "month": 1,
        "start_date": "2027-01-04", "end_date": "2027-01-10",
        "pods": [{"id": "pod1", "name": "Test pod"}],
        "employees": employees,
        "brands": [
            {
                "id": "brand1", "name": "Test brand", "pod_id": "pod1",
                "operating_calendar": "all_days", "is_active": True,
            }
        ],
        "processes": [{"id": "p1", "code": "CS", "name": "Customer support"}],
        "brand_processes": [
            {
                "id": "bp1", "brand_id": "brand1", "process_id": "p1",
                "minimum_staff": 1, "workload_units": 2,
                "operating_calendar": None, "is_active": True,
            }
        ],
        "assignments": [
            {
                "employee_id": e["id"], "brand_process_id": "bp1",
                "assignment_type": "primary" if e["id"] == "e1" else "backup",
                "proficiency": 5 if e["id"] == "e1" else 4, "is_active": True,
            }
            for e in employees
        ],
        "holidays": [], "leaves": [], "preferences": [], "coverage_overrides": [],
    }


def add_second_process(data, workload=2, second_brand=False):
    bid = "brand1"
    if second_brand:
        bid = "brand2"
        data["brands"].append({
            "id": bid, "name": "Second brand", "pod_id": "pod1",
            "operating_calendar": "all_days", "is_active": True,
        })
    data["processes"].append({"id": "p2", "code": "NDR", "name": "Delivery"})
    data["brand_processes"].append({
        "id": "bp2", "brand_id": bid, "process_id": "p2",
        "minimum_staff": 1, "workload_units": workload,
        "operating_calendar": None, "is_active": True
    })
    for e in data["employees"]:
        data["assignments"].append({
            "employee_id": e["id"], "brand_process_id": "bp2",
            "assignment_type": "primary" if e["id"] == "e1" else "backup",
            "proficiency": 4, "is_active": True,
        })


def solve(data, valid=True):
    result = generate_roster(data, time_limit=5)
    assert result["solver_status"] in ("OPTIMAL", "FEASIBLE")
    assert result["validation"] is not None
    assert result["validation"]["is_valid"] == valid
    assert result["validation"]["hard_violations"] == []
    assert len(result["entries"]) == len(data["employees"]) * 7
    return result


def test_normal_roster():
    data = fixture()
    result = solve(data)
    assert result["mode"] == "strict"
    assert result["validation"]["coverage_percentage"] == 100
    assert result["validation"]["required_staff_slots"] == 7
    for employee in data["employees"]:
        assert sum(
            e["status"] == "weekly_off"
            for e in result["entries"]
            if e["employee_id"] == employee["id"]
        ) == 1


def test_single_resource_365_day_impossibility():
    data = fixture(1)
    result = solve(data, valid=False)
    assert result["mode"] == "best_effort"
    assert result["strict_solver_status"] == "INFEASIBLE"
    assert result["validation"]["uncovered_staff_slots"] == 1


def test_approved_leave_and_backup_coverage():
    data = fixture()
    data["leaves"] = [{
        "employee_id": "e1", "start_date": "2027-01-04",
        "end_date": "2027-01-04", "leave_type": "casual", "status": "approved"
    }]
    result = solve(data)
    person = next(e for e in result["entries"] if e["employee_id"] == "e1" and e["work_date"] == "2027-01-04")
    backup = next(e for e in result["entries"] if e["employee_id"] == "e2" and e["work_date"] == "2027-01-04")
    assert person["status"] == "leave" and not person["allocations"]
    assert backup["status"] == "working"
    assert backup["allocations"][0]["is_backup"]
    assert sum(e["status"] == "weekly_off" for e in result["entries"] if e["employee_id"] == "e1") == 1


def test_compensatory_off():
    data = fixture()
    data["leaves"] = [{
        "employee_id":"e1", "start_date":"2027-01-06",
        "end_date":"2027-01-06", "leave_type":"comp_off", "status":"approved"
    }]
    result = solve(data)
    entry = next(e for e in result["entries"] if e["employee_id"]=="e1" and e["work_date"]=="2027-01-06")
    assert entry["status"]=="comp_off"
    assert not entry["allocations"]


def test_process_specific_calendar():
    data = fixture()
    data["brands"][0]["operating_calendar"] = "sundays_holidays_off"
    data["holidays"] = [{"holiday_date":"2027-01-05", "name":"Test holiday"}]
    data["brand_processes"][0]["operating_calendar"] = "all_days"
    add_second_process(data)
    result = solve(data)
    assert result["validation"]["required_staff_slots"] == 12
    for closed in ("2027-01-05", "2027-01-10"):
        ids = [
            a["brand_process_id"] for e in result["entries"]
            if e["work_date"] == closed for a in e["allocations"]
        ]
        assert ids == ["bp1"]


def test_date_specific_staffing_override():
    data = fixture()
    data["brands"][0]["operating_calendar"] = "sundays_holidays_off"
    data["coverage_overrides"] = [
        {"brand_process_id":"bp1","work_date":"2027-01-10","minimum_staff":2},
        {"brand_process_id":"bp1","work_date":"2027-01-06","minimum_staff":0}
    ]
    context = prepare(data)
    assert context["requirements"]["bp1", date(2027,1,10)] == 2
    assert context["requirements"]["bp1", date(2027,1,6)] == 0
    result = solve(data)
    assert sum(len(e["allocations"]) for e in result["entries"] if e["work_date"]=="2027-01-10") == 2
    assert sum(len(e["allocations"]) for e in result["entries"] if e["work_date"]=="2027-01-06") == 0


def test_two_staff_minimum():
    data = fixture(3)
    data["brand_processes"][0]["minimum_staff"] = 2
    result = solve(data)
    assert result["validation"]["required_staff_slots"] == 14
    assert result["validation"]["covered_staff_slots"] == 14


def test_manual_off_creates_conflict():
    data = fixture()
    result = solve(data)
    entries = deepcopy(result["entries"])
    item = next(e for e in entries if e["allocations"])
    item["status"] = "weekly_off"
    item["allocations"] = []
    validation = validate_roster(data, entries)
    assert not validation["is_valid"]
    assert validation["coverage_gaps"]
    assert any(v["type"] == "weekly_off" for v in validation["hard_violations"])


def test_manual_cross_brand_overload():
    data = fixture(3)
    data["brand_processes"][0]["workload_units"] = 5
    add_second_process(data, workload=5, second_brand=True)
    result = solve(data)
    entries = deepcopy(result["entries"])
    item = next(e for e in entries if e["allocations"])
    original = item["allocations"][0]["brand_process_id"]
    item["allocations"].append({
        "brand_process_id": "bp2" if original=="bp1" else "bp1",
        "workload_units": 5, "is_backup": True,
    })
    validation = validate_roster(data, entries)
    assert not validation["is_valid"]
    assert any(v["type"]=="overload" for v in validation["hard_violations"])


def test_unqualified_assignment_detected():
    data = fixture()
    result = solve(data)
    item = next(e for e in result["entries"] if e["allocations"])
    data["assignments"] = [a for a in data["assignments"] if a["employee_id"] != item["employee_id"]]
    validation = validate_roster(data, result["entries"])
    assert not validation["is_valid"]
    assert any(v["type"]=="eligibility" for v in validation["hard_violations"])


def test_preferred_off_honored_when_possible():
    data = fixture()
    data["preferences"] = [{
        "employee_id":"e1","preferred_date":"2027-01-04",
        "preference_type":"prefer_off","priority":5
    }]
    result = solve(data)
    assert next(e for e in result["entries"] if e["employee_id"]=="e1" and e["work_date"]=="2027-01-04")["status"]=="weekly_off"


def test_new_leave_invalidates_saved_snapshot():
    data = fixture()
    result = solve(data)
    item = next(e for e in result["entries"] if e["allocations"])
    data["leaves"].append({
        "employee_id":item["employee_id"],
        "start_date":item["work_date"], "end_date":item["work_date"],
        "leave_type":"unavailable", "status":"approved"
    })
    validation = validate_roster(data, result["entries"])
    assert not validation["is_valid"]
    assert any(v["type"]=="availability" for v in validation["hard_violations"])
    repaired = solve(data)
    assert repaired["validation"]["coverage_percentage"] == 100


def test_duplicate_entry():
    data = fixture()
    entries = solve(data)["entries"]
    validation = validate_roster(data, entries + [deepcopy(entries[0])])
    assert not validation["is_valid"]
    assert any(v["type"]=="duplicate_entry" for v in validation["hard_violations"])
