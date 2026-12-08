"""Role-targeted schedule announcements & tournament bulletins router."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, status

if __package__ and "." in __package__:
    from ..dependencies import (
        AuthUser,
        execute_with_optional_columns,
        fetch_one,
        get_db,
        get_optional_user,
        log_activity,
        require_roles,
    )
    from ..models import AnnouncementCreate, AnnouncementUpdate
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent.parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from dependencies import (
        AuthUser,
        execute_with_optional_columns,
        fetch_one,
        get_db,
        get_optional_user,
        log_activity,
        require_roles,
    )
    from models import AnnouncementCreate, AnnouncementUpdate

router = APIRouter(tags=["announcements"])

_OPTIONAL_COLS = {"category", "sport_id", "venue_name", "event_datetime"}


@router.get("/api/announcements")
def list_announcements(
    user: Optional[AuthUser] = Depends(get_optional_user),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = (
        db.table("announcements")
        .select("*")
        .order("is_pinned", desc=True)
        .order("published_at", desc=True)
        .execute()
        .data
        or []
    )
    if user and user.role == "admin":
        return rows
    role = user.role if user else "all"
    return [r for r in rows if r.get("target_role") in ("all", role)]


@router.post("/api/announcements", status_code=status.HTTP_201_CREATED)
def create_announcement(
    body: AnnouncementCreate,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    payload = body.model_dump(mode="json")
    payload["author_id"] = user.id
    created = execute_with_optional_columns(
        lambda p: db.table("announcements").insert(p).execute(),
        payload,
        _OPTIONAL_COLS,
    ).data[0]
    action = "SCHEDULE_ANNOUNCED" if body.category == "schedule" else "ANNOUNCEMENT_POSTED"
    log_activity(
        db,
        user,
        action=action,
        entity_type="announcement",
        entity_id=str(created["id"]),
        summary=f"Published {body.category} notice '{created['title']}' to role: {body.target_role}",
    )
    return created


@router.patch("/api/announcements/{announcement_id}")
def update_announcement(
    announcement_id: UUID,
    body: AnnouncementUpdate,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    current = fetch_one(db, "announcements", str(announcement_id), "Announcement")
    updates = body.model_dump(exclude_unset=True, mode="json")
    if not updates:
        return current
    updated = execute_with_optional_columns(
        lambda p: db.table("announcements").update(p).eq("id", str(announcement_id)).execute(),
        updates,
        _OPTIONAL_COLS,
    ).data
    row = updated[0] if updated else current
    log_activity(
        db,
        user,
        action="ANNOUNCEMENT_UPDATED",
        entity_type="announcement",
        entity_id=str(announcement_id),
        summary=f"Updated notice '{row['title']}' (audience: {row.get('target_role', 'all')})",
    )
    return row


@router.delete("/api/announcements/{announcement_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_announcement(
    announcement_id: UUID,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    current = fetch_one(db, "announcements", str(announcement_id), "Announcement")
    db.table("announcements").delete().eq("id", str(announcement_id)).execute()
    log_activity(
        db,
        user,
        action="ANNOUNCEMENT_DELETED",
        entity_type="announcement",
        entity_id=str(announcement_id),
        summary=f"Deleted notice '{current.get('title', announcement_id)}'",
    )
