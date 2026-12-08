"""Equipment inventory & check-out / check-in transaction logs router."""

from __future__ import annotations

import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status

if __package__ and "." in __package__:
    from ..dependencies import AuthUser, fetch_one, get_current_user, get_db, log_activity, require_roles
    from ..models import EquipmentActionRequest, EquipmentCreate
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent.parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from dependencies import AuthUser, fetch_one, get_current_user, get_db, log_activity, require_roles
    from models import EquipmentActionRequest, EquipmentCreate

router = APIRouter(tags=["equipment"])


@router.get("/api/equipment")
def list_equipment(
    sport_id: Optional[UUID] = Query(None),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    query = db.table("equipment").select("*").order("name")
    if sport_id:
        query = query.eq("sport_id", str(sport_id))
    return query.execute().data or []


@router.post("/api/equipment", status_code=status.HTTP_201_CREATED)
def create_equipment(
    body: EquipmentCreate,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    payload = body.model_dump(mode="json")
    payload["status"] = "available" if int(payload["available_quantity"]) > 0 else "checked_out"
    res = db.table("equipment").insert(payload).execute()
    created = res.data[0]
    log_activity(db, user, "EQUIPMENT_CREATED", "equipment", str(created["id"]), f"Added gear {created['name']} (qty {created['total_quantity']})")
    return created


@router.delete("/api/equipment/{equipment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_equipment(
    equipment_id: UUID,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    item = fetch_one(db, "equipment", str(equipment_id), "Equipment")
    db.table("equipment").delete().eq("id", str(equipment_id)).execute()
    log_activity(db, user, "EQUIPMENT_DELETED", "equipment", str(equipment_id), f"Deleted gear {item['name']}")


@router.post("/api/equipment/{equipment_id}/checkout")
def checkout_equipment(
    equipment_id: UUID,
    body: EquipmentActionRequest,
    user: AuthUser = Depends(require_roles("admin", "scorekeeper")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    item = fetch_one(db, "equipment", str(equipment_id), "Equipment")
    avail = int(item["available_quantity"])
    if body.quantity > avail:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Only {avail} unit(s) available for '{item['name']}' (requested {body.quantity}).",
        )
    new_avail = avail - body.quantity
    new_status = "available" if new_avail > 0 else "checked_out"
    updated = (
        db.table("equipment")
        .update(
            {
                "available_quantity": new_avail,
                "status": new_status,
                "checked_out_by": user.id,
                "checked_out_to_team_id": str(body.team_id) if body.team_id else item.get("checked_out_to_team_id"),
                "checked_out_at": datetime.now(timezone.utc).isoformat(),
            }
        )
        .eq("id", str(equipment_id))
        .execute()
        .data[0]
    )
    db.table("equipment_logs").insert(
        {
            "equipment_id": str(equipment_id),
            "action": "check_out",
            "quantity": body.quantity,
            "actor_id": user.id,
            "borrower_name": body.borrower_name or user.full_name,
            "team_id": str(body.team_id) if body.team_id else None,
            "notes": body.notes,
        }
    ).execute()
    log_activity(
        db,
        user,
        "EQUIPMENT_CHECKED_OUT",
        "equipment",
        str(equipment_id),
        f"Checked out {body.quantity}x {item['name']} to {body.borrower_name or user.full_name}",
    )
    return updated


@router.post("/api/equipment/{equipment_id}/checkin")
def checkin_equipment(
    equipment_id: UUID,
    body: EquipmentActionRequest,
    user: AuthUser = Depends(require_roles("admin", "scorekeeper")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    item = fetch_one(db, "equipment", str(equipment_id), "Equipment")
    avail = int(item["available_quantity"])
    total = int(item["total_quantity"])
    if avail + body.quantity > total:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot check in {body.quantity} unit(s): would exceed total inventory ({total}).",
        )
    new_avail = avail + body.quantity
    updated = (
        db.table("equipment")
        .update({"available_quantity": new_avail, "status": "available"})
        .eq("id", str(equipment_id))
        .execute()
        .data[0]
    )
    db.table("equipment_logs").insert(
        {
            "equipment_id": str(equipment_id),
            "action": "check_in",
            "quantity": body.quantity,
            "actor_id": user.id,
            "borrower_name": body.borrower_name or user.full_name,
            "team_id": str(body.team_id) if body.team_id else None,
            "notes": body.notes,
        }
    ).execute()
    log_activity(
        db,
        user,
        "EQUIPMENT_CHECKED_IN",
        "equipment",
        str(equipment_id),
        f"Checked in {body.quantity}x {item['name']} from {body.borrower_name or user.full_name}",
    )
    return updated


@router.get("/api/equipment/logs")
def list_equipment_logs(
    _user: AuthUser = Depends(get_current_user),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    return db.table("equipment_logs").select("*").order("created_at", desc=True).limit(100).execute().data or []
