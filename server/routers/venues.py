"""Venues and facility booking router."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status

if __package__ and "." in __package__:
    from ..dependencies import AuthUser, fetch_one, get_db, log_activity, require_roles
    from ..models import VenueCreate, VenueUpdate
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent.parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from dependencies import AuthUser, fetch_one, get_db, log_activity, require_roles
    from models import VenueCreate, VenueUpdate

router = APIRouter(tags=["venues"])


@router.get("/api/venues")
def list_venues(db: Any = Depends(get_db)) -> list[dict[str, Any]]:
    res = db.table("venues").select("*").order("name").execute()
    return res.data or []


@router.post("/api/venues", status_code=status.HTTP_201_CREATED)
def create_venue(
    body: VenueCreate,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    name = body.name.strip()
    existing = db.table("venues").select("id,name").execute().data or []
    if any(str(v.get("name") or "").strip().lower() == name.lower() for v in existing):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Venue '{name}' already exists.",
        )
    payload = body.model_dump(mode="json")
    payload["name"] = name
    res = db.table("venues").insert(payload).execute()
    created = res.data[0]
    log_activity(db, user, "VENUE_CREATED", "venue", str(created["id"]), f"Added venue {created['name']}")
    return created


@router.patch("/api/venues/{venue_id}")
def update_venue(
    venue_id: UUID,
    body: VenueUpdate,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    current = fetch_one(db, "venues", str(venue_id), "Venue")
    updates = body.model_dump(exclude_unset=True, mode="json")
    if "name" in updates and updates["name"] is not None:
        new_name = updates["name"].strip()
        existing = db.table("venues").select("id,name").execute().data or []
        if any(
            str(v.get("id")) != str(venue_id)
            and str(v.get("name") or "").strip().lower() == new_name.lower()
            for v in existing
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Venue '{new_name}' already exists.",
            )
        updates["name"] = new_name
    if not updates:
        return current
    res = db.table("venues").update(updates).eq("id", str(venue_id)).execute()
    updated = res.data[0] if res.data else current
    log_activity(db, user, "VENUE_UPDATED", "venue", str(venue_id), f"Updated venue {updated['name']} ({updated.get('status')})")
    return updated


@router.delete("/api/venues/{venue_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_venue(
    venue_id: UUID,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    current = fetch_one(db, "venues", str(venue_id), "Venue")
    db.table("venues").delete().eq("id", str(venue_id)).execute()
    log_activity(db, user, "VENUE_DELETED", "venue", str(venue_id), f"Deleted venue {current['name']}")
