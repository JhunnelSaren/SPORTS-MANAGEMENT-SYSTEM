"""Health, current user session, and profiles router."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, Depends, Query

if __package__ and "." in __package__:
    from ..database import get_storage_bucket, is_supabase_configured
    from ..dependencies import AuthUser, get_current_user, get_db
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent.parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from database import get_storage_bucket, is_supabase_configured
    from dependencies import AuthUser, get_current_user, get_db

router = APIRouter(tags=["auth"])


@router.get("/api/health")
def health_check() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "sports-management-api",
        "supabase_configured": is_supabase_configured(),
        "storage_bucket": get_storage_bucket(),
    }


@router.get("/api/me")
def read_current_user(user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    return {
        "id": user.id,
        "email": user.email,
        "role": user.role,
        "full_name": user.full_name,
    }


@router.get("/api/profiles")
def list_profiles(
    role: Optional[str] = Query(None),
    _user: AuthUser = Depends(get_current_user),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    query = db.table("profiles").select("id,email,full_name,role,avatar_url").order("full_name")
    if role:
        query = query.eq("role", role)
    return query.execute().data or []
