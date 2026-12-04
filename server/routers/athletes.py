"""Athletes CRUD & eligibility router."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status

if __package__ and "." in __package__:
    from ..dependencies import AuthUser, fetch_one, get_current_user, get_db, require_roles
    from ..models import AthleteCreate, AthleteUpdate
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent.parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from dependencies import AuthUser, fetch_one, get_current_user, get_db, require_roles
    from models import AthleteCreate, AthleteUpdate

router = APIRouter(tags=["athletes"])


@router.get("/api/athletes")
def list_athletes(
    sport_id: Optional[UUID] = Query(None),
    eligible_only: bool = Query(False),
    _user: AuthUser = Depends(get_current_user),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    query = db.table("athletes").select("*").order("full_name")
    if sport_id:
        query = query.eq("primary_sport_id", str(sport_id))
    if eligible_only:
        query = query.eq("is_eligible", True).eq("medical_clearance", True)
    res = query.execute()
    return res.data or []


@router.post("/api/athletes", status_code=status.HTTP_201_CREATED)
def create_athlete(
    body: AthleteCreate,
    _user: AuthUser = Depends(require_roles("admin", "coach")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    res = db.table("athletes").insert(body.model_dump(mode="json")).execute()
    return res.data[0]


@router.patch("/api/athletes/{athlete_id}")
def update_athlete(
    athlete_id: UUID,
    body: AthleteUpdate,
    _user: AuthUser = Depends(require_roles("admin", "coach")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    current = fetch_one(db, "athletes", str(athlete_id), "Athlete")
    updates = body.model_dump(exclude_unset=True, mode="json")
    if not updates:
        return current
    res = db.table("athletes").update(updates).eq("id", str(athlete_id)).execute()
    return res.data[0] if res.data else current


@router.delete("/api/athletes/{athlete_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_athlete(
    athlete_id: UUID,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    fetch_one(db, "athletes", str(athlete_id), "Athlete")
    db.table("athletes").delete().eq("id", str(athlete_id)).execute()
