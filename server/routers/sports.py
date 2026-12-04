"""Sports Catalog and Tournaments router."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status

if __package__ and "." in __package__:
    from ..dependencies import AuthUser, fetch_one, get_db, require_roles, slugify
    from ..models import SportCreate, SportUpdate, TournamentCreate
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent.parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from dependencies import AuthUser, fetch_one, get_db, require_roles, slugify
    from models import SportCreate, SportUpdate, TournamentCreate

router = APIRouter(tags=["sports"])


@router.get("/api/sports")
def list_sports(
    category: Optional[str] = Query(None),
    active_only: bool = Query(True),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    query = db.table("sports").select("*").order("category").order("name")
    if category:
        query = query.eq("category", category)
    if active_only:
        query = query.eq("is_active", True)
    res = query.execute()
    return res.data or []


@router.post("/api/sports", status_code=status.HTTP_201_CREATED)
def create_sport(
    body: SportCreate,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    slug = slugify(body.slug or body.name)
    existing = db.table("sports").select("id").eq("slug", slug).limit(1).execute()
    if existing.data:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Sport '{body.name}' already exists.")

    default_scales = {
        "major": {"champion": 100, "first": 75, "second": 50, "third": 25},
        "minor": {"champion": 50, "first": 35, "second": 25, "third": 15},
        "swimming": {"champion": 30, "first": 20, "second": 10, "third": 5},
    }
    payload = {
        "name": body.name.strip(),
        "slug": slug,
        "category": body.category.value,
        "participant_type": body.participant_type.value,
        "scoring_type": body.scoring_type.value,
        "min_players": body.min_players,
        "max_players": body.max_players,
        "divisions": body.divisions,
        "rules_config": body.rules_config,
        "event_tier": body.event_tier,
        "point_scale": body.point_scale or default_scales.get(body.event_tier, default_scales["minor"]),
        "is_active": body.is_active,
        "created_by": user.id,
    }
    res = db.table("sports").insert(payload).execute()
    return res.data[0]


@router.patch("/api/sports/{sport_id}")
def update_sport(
    sport_id: UUID,
    body: SportUpdate,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    current = fetch_one(db, "sports", str(sport_id), "Sport")
    updates = body.model_dump(exclude_none=True, mode="json")
    min_p = updates.get("min_players", current["min_players"])
    max_p = updates.get("max_players", current["max_players"])
    if max_p < min_p:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="max_players cannot be less than min_players.")
    if not updates:
        return current
    res = db.table("sports").update(updates).eq("id", str(sport_id)).execute()
    return res.data[0] if res.data else current


@router.get("/api/tournaments")
def list_tournaments(db: Any = Depends(get_db)) -> list[dict[str, Any]]:
    res = db.table("tournaments").select("*").order("start_date", desc=True).execute()
    return res.data or []


@router.post("/api/tournaments", status_code=status.HTTP_201_CREATED)
def create_tournament(
    body: TournamentCreate,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    res = db.table("tournaments").insert(body.model_dump(mode="json")).execute()
    return res.data[0]
