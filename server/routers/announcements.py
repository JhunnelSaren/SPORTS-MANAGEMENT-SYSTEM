"""Announcements & tournament bulletins router."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, status

if __package__ and "." in __package__:
    from ..dependencies import AuthUser, fetch_one, get_db, get_optional_user, require_roles
    from ..models import AnnouncementCreate
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent.parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from dependencies import AuthUser, fetch_one, get_db, get_optional_user, require_roles
    from models import AnnouncementCreate

router = APIRouter(tags=["announcements"])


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
    return db.table("announcements").insert(payload).execute().data[0]


@router.delete("/api/announcements/{announcement_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_announcement(
    announcement_id: UUID,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    fetch_one(db, "announcements", str(announcement_id), "Announcement")
    db.table("announcements").delete().eq("id", str(announcement_id)).execute()
