"""Venues and facility booking router."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, status

if __package__ and "." in __package__:
    from ..dependencies import AuthUser, fetch_one, get_db, require_roles
    from ..models import VenueCreate, VenueUpdate
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent.parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from dependencies import AuthUser, fetch_one, get_db, require_roles
    from models import VenueCreate, VenueUpdate

router = APIRouter(tags=["venues"])


@router.get("/api/venues")
def list_venues(db: Any = Depends(get_db)) -> list[dict[str, Any]]:
    res = db.table("venues").select("*").order("name").execute()
    return res.data or []


@router.post("/api/venues", status_code=status.HTTP_201_CREATED)
def create_venue(
    body: VenueCreate,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    res = db.table("venues").insert(body.model_dump(mode="json")).execute()
    return res.data[0]


@router.patch("/api/venues/{venue_id}")
def update_venue(
    venue_id: UUID,
    body: VenueUpdate,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    current = fetch_one(db, "venues", str(venue_id), "Venue")
    updates = body.model_dump(exclude_unset=True, mode="json")
    if not updates:
        return current
    res = db.table("venues").update(updates).eq("id", str(venue_id)).execute()
    return res.data[0] if res.data else current


@router.delete("/api/venues/{venue_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_venue(
    venue_id: UUID,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    fetch_one(db, "venues", str(venue_id), "Venue")
    db.table("venues").delete().eq("id", str(venue_id)).execute()
