import os
from calendar import month_name

from rosteriq.database import db
from rosteriq.services.data_service import data_service
from rosteriq.scheduling.solver import generate_roster
from rosteriq.scheduling.validator import validate_roster


class RosterService:

    def generate(self, year, month, strategy="maximum_coverage", baseline_entries=None):
        data = data_service.get_month_data(year, month)

        result = generate_roster(
            data,
            time_limit=max(5, min(60, int(os.getenv("ROSTER_SOLVER_TIME_LIMIT", "15")))),
            strategy=strategy,
            baseline_entries=baseline_entries
        )

        result["year"] = year
        result["month"] = month

        return result

    def validate(self, year, month, entries):
        data = data_service.get_month_data(year, month)

        return validate_roster(data, entries)

    def save(self, year, month, entries):
        data = data_service.get_month_data(year, month)

        validation = validate_roster(data, entries)

        if validation["hard_violations"]:
            return {
                "saved": False,
                "validation": validation
            }

        assignment_map = {
            (
                a["employee_id"],
                a["brand_process_id"]
            ): a["assignment_type"]
            for a in data["assignments"]
        }

        for entry in entries:
            for allocation in entry["allocations"]:
                allocation["is_backup"] = (
                    assignment_map[
                        (
                            entry["employee_id"],
                            allocation["brand_process_id"]
                        )
                    ] == "backup"
                )

        roster_id = db.rpc(
            "save_roster",
            {
                "p_month": f"{year}-{month:02d}-01",
                "p_name": f"{month_name[month]} {year} Roster",
                "p_status": (
                    "generated"
                    if validation["is_valid"]
                    else "draft"
                ),
                "p_solver_status": "VALIDATED",
                "p_objective": None,
                "p_solve_time": None,
                "p_validation": validation,
                "p_entries": entries
            }
        )

        return {
            "saved": True,
            "roster_id": roster_id,
            "validation": validation
        }

    def list_rosters(self):
        return db.select(
            "rosters",
            order="created_at.desc,id.asc"
        )

    def get_roster(self, roster_id):
        rosters = db.select(
            "rosters",
            filters={"id": f"eq.{roster_id}"}
        )

        if not rosters:
            return None

        roster = rosters[0]

        entries = db.select(
            "roster_entries",
            columns="*,roster_allocations(*)",
            filters={
                "roster_id": f"eq.{roster_id}"
            },
            order="work_date.asc,id.asc"
        )

        for entry in entries:
            entry["allocations"] = entry.pop(
                "roster_allocations", []
            )

        roster["entries"] = entries

        return roster


roster_service = RosterService()
