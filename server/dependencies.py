"""Shared FastAPI dependencies for authentication, RBAC, and DB query helpers."""

from __future__ import annotations

import base64
import hashlib
import json
import re
import sys
import threading
import time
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
    username: Optional[str] = None
    is_active: bool = True


def slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.strip().lower()).strip("-")
    return slug or "sport"


def get_db(credentials: Optional[HTTPAuthorizationCredentials] = Depends(security)) -> Any:
    try:
        token = credentials.credentials if credentials else None
        return get_scoped_client(token)
    except DatabaseNotConfiguredError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc


_AUTH_CACHE_LOCK = threading.Lock()
_AUTH_CACHE: dict[str, tuple[float, "AuthUser"]] = {}
_AUTH_VERIFY_TTL_SECONDS = 12.0


def invalidate_auth_cache(user_id: Optional[str] = None) -> None:
    """Clear cached JWT-to-AuthUser entries cleanly when an account or role changes."""
    with _AUTH_CACHE_LOCK:
        if user_id is None:
            _AUTH_CACHE.clear()
            return
        stale_keys = [k for k, (_, u) in _AUTH_CACHE.items() if u.id == str(user_id)]
        for k in stale_keys:
            _AUTH_CACHE.pop(k, None)


def _jwt_expiry_timestamp(token: str) -> Optional[float]:
    try:
        parts = token.split(".")
        if len(parts) < 2:
            return None
        b64 = parts[1] + ("=" * ((4 - len(parts[1]) % 4) % 4))
        claims = json.loads(base64.urlsafe_b64decode(b64.encode("ascii")).decode("utf-8"))
        exp = claims.get("exp")
        return float(exp) if isinstance(exp, (int, float)) else None
    except Exception:
        return None


def get_optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
) -> Optional[AuthUser]:
    if not credentials or not credentials.credentials:
        return None
    token = credentials.credentials
    token_key = hashlib.sha256(token.encode("utf-8")).hexdigest()
    now_wall = time.time()
    now_mono = time.monotonic()

    exp_ts = _jwt_expiry_timestamp(token)
    if exp_ts is not None and now_wall >= exp_ts:
        with _AUTH_CACHE_LOCK:
            _AUTH_CACHE.pop(token_key, None)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired access token.")

    with _AUTH_CACHE_LOCK:
        cached = _AUTH_CACHE.get(token_key)
        if cached and now_mono < cached[0]:
            cached_user = cached[1]
            return AuthUser(
                id=cached_user.id,
                email=cached_user.email,
                role=cached_user.role,
                full_name=cached_user.full_name,
                access_token=token,
                username=cached_user.username,
                is_active=cached_user.is_active,
            )

    sb_user = None
    last_exc: Optional[Exception] = None
    for attempt in range(2):
        try:
            auth_client = get_supabase_auth_client()
            user_resp = auth_client.auth.get_user(token)
            sb_user = getattr(user_resp, "user", None)
            last_exc = None
            break
        except DatabaseNotConfiguredError as exc:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
        except PermissionError as exc:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired access token.") from exc
        except Exception as exc:
            last_exc = exc
            if "invalid" in str(exc).lower() or "expired" in str(exc).lower() or "jwt" in str(exc).lower():
                break

    if last_exc is not None or sb_user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired access token.")

    db = get_scoped_client(token)
    try:
        prof_res = (
            db.table("profiles")
            .select("id,email,username,full_name,role,is_active")
            .eq("id", str(sb_user.id))
            .limit(1)
            .execute()
        )
    except Exception:
        prof_res = db.table("profiles").select("id,email,full_name,role").eq("id", str(sb_user.id)).limit(1).execute()
    if prof_res.data:
        prof = prof_res.data[0]
        if prof.get("is_active") is False:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This account has been deactivated by an administrator.",
            )
        auth_user = AuthUser(
            id=str(prof["id"]),
            email=prof.get("email") or getattr(sb_user, "email", "") or "",
            role=prof.get("role", "athlete"),
            full_name=prof.get("full_name", "User"),
            access_token=token,
            username=prof.get("username"),
            is_active=bool(prof.get("is_active", True)),
        )
    else:
        meta = getattr(sb_user, "user_metadata", None) or {}
        auth_user = AuthUser(
            id=str(sb_user.id),
            email=getattr(sb_user, "email", "") or "",
            role="athlete",
            full_name=meta.get("full_name", "User"),
            access_token=token,
            username=meta.get("username"),
        )

    ttl = _AUTH_VERIFY_TTL_SECONDS
    if exp_ts is not None:
        ttl = min(ttl, max(1.0, exp_ts - time.time()))
    with _AUTH_CACHE_LOCK:
        if len(_AUTH_CACHE) >= 256:
            expired = [k for k, (exp, _) in _AUTH_CACHE.items() if now_mono >= exp]
            for k in expired:
                _AUTH_CACHE.pop(k, None)
            if len(_AUTH_CACHE) >= 256:
                _AUTH_CACHE.clear()
        _AUTH_CACHE[token_key] = (now_mono + ttl, auth_user)
    return auth_user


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


def is_missing_relation_error(exc: Exception) -> bool:
    code = str(getattr(exc, "code", "") or "").upper()
    message = str(getattr(exc, "message", "") or exc).lower()
    if code == "PGRST205":
        return True
    if "could not find the table" in message:
        return True
    if "relation" in message and "does not exist" in message:
        return True
    if "404" in message and "rest/v1/" in message:
        return True
    return False


def raise_for_db_error(exc: Exception, migration_hint: str = "20261208_proposal_modules.sql") -> None:
    if is_missing_relation_error(exc):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Proposal database tables are not applied on this Supabase instance yet. Run database/migrations/{migration_hint} in Supabase SQL Editor.",
        ) from exc
    raise exc


def safe_select_rows(
    db: Any,
    table: str,
    configure_query: Optional[Callable[[Any], Any]] = None,
) -> tuple[list[dict[str, Any]], bool]:
    try:
        table_ref = db.table(table)
        query = configure_query(table_ref) if configure_query else table_ref.select("*")
        res = query.execute()
        return (list(res.data or []), True)
    except Exception as exc:
        if is_missing_relation_error(exc):
            return ([], False)
        raise


def is_missing_column_error(exc: Exception) -> bool:
    code = str(getattr(exc, "code", "") or "").upper()
    message = str(getattr(exc, "message", "") or exc).lower()
    return code == "PGRST204" or ("could not find the" in message and "column" in message)


def execute_with_optional_columns(
    write_fn: Callable[[dict[str, Any]], Any],
    payload: dict[str, Any],
    optional_keys: set[str],
) -> Any:
    try:
        return write_fn(payload)
    except Exception as exc:
        if not is_missing_column_error(exc):
            raise
        trimmed = {k: v for k, v in payload.items() if k not in optional_keys}
        if len(trimmed) == len(payload) or not trimmed:
            raise
        return write_fn(trimmed)


def log_activity(
    db: Any,
    user: Optional[AuthUser],
    action: str,
    entity_type: str,
    entity_id: Optional[str] = None,
    summary: str = "",
    reason: Optional[str] = None,
    details: Optional[dict[str, Any]] = None,
) -> Optional[dict[str, Any]]:
    payload = {
        "actor_id": user.id if user else None,
        "actor_name": user.full_name if user else "System",
        "actor_role": user.role if user else "system",
        "action": action,
        "entity_type": entity_type,
        "entity_id": str(entity_id) if entity_id else None,
        "summary": summary or f"{action} on {entity_type}",
        "reason": reason,
        "details": details or {},
    }
    try:
        res = db.table("activity_logs").insert(payload).execute()
        return res.data[0] if res.data else None
    except Exception as exc:
        if is_missing_relation_error(exc):
            return None
        return None
