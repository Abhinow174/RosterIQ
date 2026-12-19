"""Tests use fictional in-memory data only; no Supabase requests."""
from copy import deepcopy

import pytest
from test_scheduling import fixture
from rosteriq.scheduling.solver import generate_roster
from rosteriq.scheduling.validator import validate_roster


def signature(entries):
    return {
        (e["employee_id"], e["work_date"]): (
            e["status"],
            frozenset(
                (a["brand_process_id"], a["workload_units"], a["is_backup"])
                for a in e["allocations"]
            ),
        )
        for e in entries
    }


def assert_safe(result, valid=True):
    assert result["solver_status"] in {"OPTIMAL", "FEASIBLE"}, result
    assert result["validation"]["hard_violations"] == []
    assert result["validation"]["is_valid"] is valid


@pytest.mark.parametrize("strategy", ["maximum_coverage", "fair_scheduling", "employee_preferences", "minimum_disruption"])
def test_all_strategies_preserve_mandatory_constraints(strategy):
    data = fixture()
    base = generate_roster(data, time_limit=5)["entries"]
    result = generate_roster(data, time_limit=5, strategy=strategy, baseline_entries=base)
    assert result["strategy"] == strategy
    assert_safe(result)
    assert result["validation"]["coverage_percentage"] == 100
    assert result["validation"]["quality"] is not None
    assert validate_roster(data, result["entries"]) == result["validation"]


def test_fairness_balances_capacity_adjusted_load():
    data = fixture()
    primary = generate_roster(data, time_limit=5)
    fair = generate_roster(data, time_limit=5, strategy="fair_scheduling")
    assert_safe(primary)
    assert_safe(fair)
    assert primary["solver_status"] == fair["solver_status"] == "OPTIMAL"
    assert fair["validation"]["quality"]["utilization_spread"] < primary["validation"]["quality"]["utilization_spread"]
    assert fair["validation"]["quality"]["weekend_off_spread"] == 0
    assert signature(primary["entries"]) != signature(fair["entries"])


def test_preferences_priority_when_requests_conflict():
    data = fixture()
    # e1 has one weekly off. Both requests cannot be met, so favour Monday.
    data["preferences"] = [
        {"employee_id":"e1", "preferred_date":"2027-01-04", "preference_type":"prefer_off", "priority":5},
        {"employee_id":"e1", "preferred_date":"2027-01-05", "preference_type":"prefer_off", "priority":1},
    ]
    selected = generate_roster(data, time_limit=5, strategy="employee_preferences")
    assert_safe(selected)
    assert selected["validation"]["quality"]["preference_satisfaction"] == 83.33
    monday = next(e for e in selected["entries"] if e["work_date"] == "2027-01-04" and e["employee_id"] == "e1")
    assert monday["status"] == "weekly_off"


def test_minimum_disruption_preserves_valid_baseline():
    data = fixture()
    baseline = generate_roster(data, time_limit=5, strategy="fair_scheduling")["entries"]
    result = generate_roster(data, time_limit=5, strategy="minimum_disruption", baseline_entries=baseline)
    assert_safe(result)
    assert signature(result["entries"]) == signature(baseline)


def test_minimum_disruption_repairs_approved_absence():
    data = fixture()
    baseline = generate_roster(data, time_limit=5)["entries"]
    original = deepcopy(baseline)
    affected = next(e for e in baseline if e["allocations"])
    data["leaves"].append({
        "employee_id": affected["employee_id"], "start_date": affected["work_date"],
        "end_date": affected["work_date"], "leave_type": "casual", "status": "approved",
    })
    revised = generate_roster(data, time_limit=5, strategy="minimum_disruption", baseline_entries=baseline)
    assert_safe(revised)
    assert signature(revised["entries"]) != signature(baseline)
    assert baseline == original
    actual = next(e for e in revised["entries"] if e["employee_id"] == affected["employee_id"] and e["work_date"] == affected["work_date"])
    assert actual["status"] == "leave" and not actual["allocations"]


@pytest.mark.parametrize("strategy", ["maximum_coverage", "fair_scheduling", "employee_preferences", "minimum_disruption"])
def test_best_effort_never_trades_coverage_for_soft_goals(strategy):
    data = fixture(1)
    baseline = generate_roster(data, time_limit=5)["entries"]
    result = generate_roster(data, time_limit=5, strategy=strategy, baseline_entries=baseline)
    assert_safe(result, valid=False)
    assert result["mode"] == "best_effort"
    assert result["validation"]["uncovered_staff_slots"] == 1


def test_missing_baseline_is_rejected():
    with pytest.raises(ValueError, match="existing roster"):
        generate_roster(fixture(), strategy="minimum_disruption")


def test_quality_absent_when_hard_rules_fail():
    data = fixture()
    entries = generate_roster(data, time_limit=5)["entries"]
    assert validate_roster(data, entries[:-1])["quality"] is None
