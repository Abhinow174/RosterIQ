from datetime import date
from calendar import monthrange
from concurrent.futures import ThreadPoolExecutor

from rosteriq.database import db


class SchedulingDataService:

    def get_month_data(
        self,
        year: int,
        month: int
    ) -> dict:

        start_date = date(year, month, 1)

        end_date = date(
            year,
            month,
            monthrange(year, month)[1]
        )

        queries = {
            "pods": lambda: db.select("pods"),

            "employees": lambda: db.select(
                "employees",
                filters={"is_active": "eq.true"}
            ),

            "brands": lambda: db.select(
                "brands",
                filters={"is_active": "eq.true"}
            ),

            "processes": lambda: db.select(
                "processes"
            ),

            "brand_processes": lambda: db.select(
                "brand_processes",
                filters={"is_active": "eq.true"}
            ),

            "assignments": lambda: db.select(
                "assignments",
                filters={"is_active": "eq.true"}
            ),

            "leaves": lambda: db.select(
                "leaves",
                filters={
                    "status": "eq.approved",
                    "start_date": f"lte.{end_date}",
                    "end_date": f"gte.{start_date}"
                }
            ),

            "holidays": lambda: db.select(
                "holidays",
                filters={
                    "and": (
                        f"(holiday_date.gte.{start_date},"
                        f"holiday_date.lte.{end_date})"
                    )
                }
            ),

            "coverage_overrides": lambda: db.select(
                "coverage_overrides",
                filters={
                    "and": (
                        f"(work_date.gte.{start_date},"
                        f"work_date.lte.{end_date})"
                    )
                }
            ),

            "preferences": lambda: db.select(
                "preferences",
                filters={
                    "and": (
                        f"(preferred_date.gte.{start_date},"
                        f"preferred_date.lte.{end_date})"
                    )
                }
            )
        }

        with ThreadPoolExecutor(
            max_workers=5
        ) as executor:

            futures = {
                name: executor.submit(query)
                for name, query in queries.items()
            }

            result = {
                name: future.result()
                for name, future in futures.items()
            }

        result["year"] = year
        result["month"] = month
        result["start_date"] = start_date.isoformat()
        result["end_date"] = end_date.isoformat()

        return result


data_service = SchedulingDataService()
