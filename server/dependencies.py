"""Shared FastAPI dependencies for authentication, RBAC, and DB query helpers."""

from __future__ import annotations

import re
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Optional

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

if __package__:
    from .database import (
        DatabaseNotConfiguredError,
        get_scoped_client,
        get_supabase_auth_client,
    )
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from database import (
        DatabaseNotConfiguredError,
        get_scoped_client,
        get_supabase_auth_client,
    )

security = HTTPBearer(auto_error=False)


@dataclass
class AuthUser:
    id: str
    email: str
    role: str
    full_name: str
    access_token: Optional[str] = None


def slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.strip().lower()).strip("-")
    return slug or "sport"


def get_db(credentials: Optional[HTTPAuthorizationCredentials] = Depends(security)) -> Any:
    try:
        token = credentials.credentials if credentials else None
        return get_scoped_client(token)
    except DatabaseNotConfiguredError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc


def get_optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
) -> Optional[AuthUser]:
    if not credentials or not credentials.credentials:
        return None
    token = credentials.credentials
    try:
        auth_client = get_supabase_auth_client()
        user_resp = auth_client.auth.get_user(token)
    except DatabaseNotConfiguredError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired access token.") from exc

    sb_user = getattr(user_resp, "user", None)
    if sb_user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired access token.")

    db = get_scoped_client(token)
    prof_res = db.table("profiles").select("id,email,full_name,role").eq("id", str(sb_user.id)).limit(1).execute()
    if prof_res.data:
        prof = prof_res.data[0]
        return AuthUser(
            id=str(prof["id"]),
            email=prof.get("email") or getattr(sb_user, "email", "") or "",
            role=prof.get("role", "athlete"),
            full_name=prof.get("full_name", "User"),
            access_token=token,
        )

    meta = getattr(sb_user, "user_metadata", None) or {}
    return AuthUser(
        id=str(sb_user.id),
        email=getattr(sb_user, "email", "") or "",
        role=meta.get("role", "athlete"),
        full_name=meta.get("full_name", "User"),
        access_token=token,
    )


def get_current_user(user: Optional[AuthUser] = Depends(get_optional_user)) -> AuthUser:
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")
    return user


def require_roles(*allowed_roles: str) -> Callable[[AuthUser], AuthUser]:
    def _checker(user: AuthUser = Depends(get_current_user)) -> AuthUser:
        if user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role '{user.role}' is not permitted for this action. Allowed: {', '.join(allowed_roles)}.",
            )
        return user

    return _checker


def fetch_one(db: Any, table: str, row_id: str, label: str) -> dict[str, Any]:
    res = db.table(table).select("*").eq("id", row_id).limit(1).execute()
    if not res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"{label} not found.")
    return res.data[0]


def get_match_participants_map(db: Any, match_ids: list[str]) -> dict[str, list[dict[str, Any]]]:
    if not match_ids:
        return {}
    res = db.table("match_participants").select("*").in_("match_id", match_ids).execute()
    grouped: dict[str, list[dict[str, Any]]] = {}
    for row in res.data or []:
        grouped.setdefault(str(row["match_id"]), []).append(row)
    return grouped


def ensure_team_roster_ready(db: Any, team_id: str, sport: dict[str, Any]) -> None:
    team = fetch_one(db, "teams", team_id, "Team")
    roster_res = (
        db.table("team_rosters")
        .select("id")
        .eq("team_id", team_id)
        .eq("is_active", True)
        .execute()
    )
    count = len(roster_res.data or [])
    min_players = int(sport.get("min_players", 1))
    max_players = int(sport.get("max_players", 1))
    if count < min_players:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Team '{team['name']}' has {count}/{min_players} minimum required active players for {sport['name']}.",
        )
    if count > max_players:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Team '{team['name']}' exceeds maximum roster size ({count}/{max_players}) for {sport['name']}.",
        )


def sync_team_status_from_roster(db: Any, team_id: str, sport: dict[str, Any]) -> dict[str, Any]:
    team = fetch_one(db, "teams", team_id, "Team")
    roster_res = (
        db.table("team_rosters")
        .select("id")
        .eq("team_id", team_id)
        .eq("is_active", True)
        .execute()
    )
    count = len(roster_res.data or [])
    min_players = int(sport.get("min_players", 1))
    new_status = team["status"]
    if team["status"] == "pending" and count >= min_players:
        new_status = "active"
    elif team["status"] == "active" and count < min_players:
        new_status = "pending"

    if new_status != team["status"]:
        updated = db.table("teams").update({"status": new_status}).eq("id", team_id).execute()
        if updated.data:
            team = updated.data[0]
    team["roster_count"] = count
    team["roster_ready"] = count >= min_players
    return team
