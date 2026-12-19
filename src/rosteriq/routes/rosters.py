from datetime import date
from typing import Literal
from uuid import UUID
from hmac import compare_digest
from threading import BoundedSemaphore

from fastapi import (
    APIRouter,
    HTTPException,
    Header,
    Query
)

from pydantic import BaseModel, Field

from rosteriq.config import settings
from rosteriq.services.roster_service import roster_service
from rosteriq.services.data_service import data_service


router = APIRouter(prefix="/api", tags=["Roster"])

solver_slot = BoundedSemaphore(1)


class MonthRequest(BaseModel):
    year: int = Field(ge=2020, le=2100)
    month: int = Field(ge=1, le=12)


class Allocation(BaseModel):
    brand_process_id: UUID
    workload_units: int = Field(gt=0)
    is_backup: bool = False


class RosterEntry(BaseModel):
    employee_id: UUID
    work_date: date

    status: Literal[
        "working",
        "weekly_off",
        "leave",
        "comp_off",
        "holiday",
        "unavailable"
    ]

    allocations: list[Allocation] = Field(
        default_factory=list,
        max_length=100
    )

    is_manual_override: bool = False


class GenerateRequest(MonthRequest):
    strategy: Literal[
        "maximum_coverage", "fair_scheduling",
        "employee_preferences", "minimum_disruption"
    ] = "maximum_coverage"
    baseline_entries: list[RosterEntry] | None = Field(default=None, max_length=10000)


class ValidateRequest(MonthRequest):
    entries: list[RosterEntry] = Field(
        max_length=10000
    )


def require_admin(key):
    expected = settings.roster_admin_key

    if not expected:
        raise HTTPException(
            status_code=503,
            detail="Administrative access not configured"
        )

    if not key or not compare_digest(
        key.encode(),
        expected.get_secret_value().encode()
    ):
        raise HTTPException(
            status_code=403,
            detail="Administrative access required"
        )


@router.get("/data")
def get_data(
    year: int = Query(2027, ge=2020, le=2100),
    month: int = Query(1, ge=1, le=12)
):
    data = data_service.get_month_data(year, month)

    for employee in data["employees"]:
        employee.pop("email", None)

    for leave in data["leaves"]:
        leave.pop("reason", None)

    return data


@router.post("/rosters/generate")
def generate(request: GenerateRequest):

    if request.strategy == "minimum_disruption" and not request.baseline_entries:
        raise HTTPException(status_code=422, detail="Generate or load a baseline roster first")
    if request.baseline_entries and any(
        (e.work_date.year, e.work_date.month) != (request.year, request.month)
        for e in request.baseline_entries
    ):
        raise HTTPException(status_code=422, detail="Baseline entries must belong to the selected month")

    if not solver_slot.acquire(blocking=False):
        raise HTTPException(
            status_code=429,
            detail="Another roster is being generated"
        )

    try:
        return roster_service.generate(
            request.year,
            request.month,
            strategy=request.strategy,
            baseline_entries=[e.model_dump(mode="json") for e in request.baseline_entries]
            if request.baseline_entries else None
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    finally:
        solver_slot.release()


@router.post("/rosters/validate")
def validate(request: ValidateRequest):
    entries = [
        e.model_dump(mode="json")
        for e in request.entries
    ]

    return roster_service.validate(
        request.year,
        request.month,
        entries
    )


@router.post("/rosters/save")
def save(
    request: ValidateRequest,
    x_admin_key: str | None = Header(default=None)
):
    require_admin(x_admin_key)

    entries = [
        e.model_dump(mode="json")
        for e in request.entries
    ]

    result = roster_service.save(
        request.year,
        request.month,
        entries
    )

    if not result["saved"]:
        raise HTTPException(
            status_code=422,
            detail=result["validation"]
        )

    return result


@router.get("/rosters")
def list_rosters():
    return roster_service.list_rosters()


@router.get("/rosters/{roster_id}")
def get_roster(roster_id: UUID):
    roster = roster_service.get_roster(str(roster_id))

    if not roster:
        raise HTTPException(
            status_code=404,
            detail="Roster not found"
        )

    return roster
