from concurrent.futures import ThreadPoolExecutor
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Header, HTTPException
from rosteriq.database import db, DatabaseError
from rosteriq.routes.rosters import require_admin

router = APIRouter(prefix="/api/manage", tags=["Configuration"])

# An explicit allowlist, not arbitrary table/column access.
FIELDS = {
    "employees": "employee_code full_name pod_id role daily_capacity weekly_offs is_active",
    "pods": "name description lead_id",
    "brands": "name pod_id operating_calendar is_active",
    "processes": "code name description",
    "brand_processes": "brand_id process_id minimum_staff workload_units operating_calendar is_active",
    "assignments": "employee_id brand_process_id assignment_type proficiency is_active",
    "leaves": "employee_id start_date end_date leave_type status reason",
    "holidays": "holiday_date name",
    "preferences": "employee_id preferred_date preference_type priority",
    "coverage_overrides": "brand_process_id work_date minimum_staff",
}

DELETABLE = {"leaves", "holidays", "preferences", "coverage_overrides"}
DEACTIVATABLE = {"employees", "brands", "brand_processes", "assignments"}


def allowed(table: str):
    if table not in FIELDS:
        raise HTTPException(404, "Unknown configuration resource")
    return FIELDS[table].split()


def clean(table: str, payload: dict[str, Any]):
    permitted = allowed(table)
    if not payload or set(payload) - set(permitted):
        raise HTTPException(422, "Invalid configuration fields")
    if any(isinstance(v, (dict, list)) for v in payload.values()):
        raise HTTPException(422, "Only scalar field values are accepted")
    if any(isinstance(v, str) and len(v) > 500 for v in payload.values()):
        raise HTTPException(422, "Field is too long")
    return payload


@router.get("")
def get_configuration(x_admin_key: str | None = Header(None)):
    require_admin(x_admin_key)
    def fetch(table):
        return db.select(table, columns="id," + ",".join(allowed(table)))
    try:
        with ThreadPoolExecutor(max_workers=5) as pool:
            return dict(zip(FIELDS, pool.map(fetch, FIELDS)))
    except DatabaseError:
        raise HTTPException(503, "Could not load configuration")


@router.post("/{table}")
def add_record(table: str, payload: dict[str, Any], x_admin_key: str | None = Header(None)):
    require_admin(x_admin_key)
    payload = clean(table, payload)
    try:
        return db.insert(table, payload)
    except DatabaseError:
        raise HTTPException(422, "Could not create record. Check required fields, duplicates and related records.")


@router.patch("/{table}/{record_id}")
def edit_record(table: str, record_id: UUID, payload: dict[str, Any], x_admin_key: str | None = Header(None)):
    require_admin(x_admin_key)
    payload = clean(table, payload)
    try:
        result = db.update(table, payload, {"id": f"eq.{record_id}"})
    except DatabaseError:
        raise HTTPException(422, "Could not update record. Check field values and related records.")
    if not result:
        raise HTTPException(404, "Record not found")
    return result


@router.delete("/{table}/{record_id}")
def remove_record(table: str, record_id: UUID, x_admin_key: str | None = Header(None)):
    require_admin(x_admin_key)
    allowed(table)
    filters = {"id": f"eq.{record_id}"}
    try:
        if table in DEACTIVATABLE:
            result = db.update(table, {"is_active": False}, filters)
        elif table in DELETABLE:
            result = db.delete(table, filters)
        else:
            raise HTTPException(409, "This record cannot be removed because related records may depend on it")
    except DatabaseError:
        raise HTTPException(409, "Related records prevent this change")
    if not result:
        raise HTTPException(404, "Record not found")
    return {"removed": True}
