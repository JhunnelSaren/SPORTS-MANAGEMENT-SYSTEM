"""Health, username login resolution, current user session, Admin user management, and editable login page settings."""

from __future__ import annotations

import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status

if __package__ and "." in __package__:
    from ..database import (
        get_db_host,
        get_storage_bucket,
        get_supabase_client,
        get_supabase_project_ref,
        is_supabase_configured,
    )
    from ..dependencies import (
        AuthUser,
        get_current_user,
        get_db,
        invalidate_auth_cache,
        is_missing_relation_error,
        log_activity,
        require_roles,
        safe_select_rows,
    )
    from ..models import AdminUserCreate, AdminUserUpdate, LoginResolveRequest, LoginSettingsUpdate
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent.parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from database import (
        get_db_host,
        get_storage_bucket,
        get_supabase_client,
        get_supabase_project_ref,
        is_supabase_configured,
    )
    from dependencies import (
        AuthUser,
        get_current_user,
        get_db,
        invalidate_auth_cache,
        is_missing_relation_error,
        log_activity,
        require_roles,
        safe_select_rows,
    )
    from models import AdminUserCreate, AdminUserUpdate, LoginResolveRequest, LoginSettingsUpdate

router = APIRouter(tags=["auth"])

DEFAULT_LOGIN_SETTINGS: dict[str, Any] = {
    "id": "login_page",
    "brand_name": "SportPulse",
    "hero_title": "Modern Sports & Event Operations",
    "hero_description": (
        "Create custom sports events, enroll participating teams, announce role-targeted "
        "schedules, generate per-sport brackets, and track live scores in real time."
    ),
    "feature_1_title": "1. Custom Events, Sports & Teams",
    "feature_1_body": "Build any event, choose included sports, and enroll participating teams in one clean setup flow.",
    "feature_2_title": "2. Per-Sport Brackets & Role Schedules",
    "feature_2_body": "Generate elimination brackets or round-robin fixtures for each sport and publish role-targeted schedule notices.",
    "feature_3_title": "3. Live Scoring, Stats & Audit Logs",
    "feature_3_body": "Record official match results dynamically with mandatory audit trails, attendance, box scores, and CSV exports.",
    "hero_footer": "Connected directly to Supabase PostgreSQL & FastAPI REST Services.",
    "form_title": "Welcome Back",
    "form_subtitle": "Sign in with your username and password to continue.",
    "register_title": "Create Your Account",
    "register_description": "Register with a username and email to join as an Athlete / Viewer.",
}


def _extract_pg_error_message(exc: Exception) -> str:
    msg = getattr(exc, "message", None) or str(exc)
    if isinstance(msg, dict):
        msg = msg.get("message") or str(msg)
    return str(msg).strip() or "Database operation failed."


@router.get("/api/health")
def health_check() -> dict[str, Any]:
    configured = is_supabase_configured()
    db_connected = False
    db_error: Optional[str] = None
    if configured:
        try:
            get_supabase_client().table("site_settings").select("id").limit(1).execute()
            db_connected = True
        except Exception as exc:
            db_error = _extract_pg_error_message(exc)
    payload: dict[str, Any] = {
        "status": "ok",
        "service": "sports-management-api",
        "supabase_configured": configured,
        "database_connected": db_connected,
        "project_ref": get_supabase_project_ref(),
        "db_host": get_db_host(),
        "storage_bucket": get_storage_bucket(),
    }
    if db_error and not db_connected:
        payload["database_error"] = db_error
    return payload


@router.post("/api/auth/resolve-login")
def resolve_login_identifier(
    body: LoginResolveRequest,
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    """Resolve a username (e.g. 'admin', 'athlete', 'scorekeeper') or email to its auth email."""
    ident = body.identifier.strip().lower()
    if not ident:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please enter your username or email.")

    if hasattr(db, "rpc"):
        try:
            res = db.rpc("resolve_login_email", {"p_identifier": ident}).execute()
            resolved = res.data
            if isinstance(resolved, list):
                resolved = resolved[0] if resolved else None
            if not resolved:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Username not found. Check your username or email and try again.",
                )
            return {"email": str(resolved)}
        except HTTPException:
            raise
        except Exception as exc:
            msg = _extract_pg_error_message(exc)
            if "ACCOUNT_DISABLED" in msg:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="This account has been deactivated by an administrator.",
                ) from exc
            # Fallback if RPC doesn't exist in mock/legacy DB
            if "function" not in msg.lower() and "404" not in msg:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=msg) from exc

    # Fallback table lookup (used by unit test mock DB or pre-migration environments)
    rows = db.table("profiles").select("email,username,is_active").execute().data or []
    for row in rows:
        if ident == str(row.get("username") or "").lower() or ident == str(row.get("email") or "").lower():
            if row.get("is_active") is False:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="This account has been deactivated by an administrator.",
                )
            return {"email": row["email"]}

    if "@" in ident:
        return {"email": ident}
    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="Username not found. Check your username or email and try again.",
    )


@router.get("/api/me")
def read_current_user(user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    return {
        "id": user.id,
        "username": user.username,
        "email": user.email,
        "role": user.role,
        "full_name": user.full_name,
        "is_active": user.is_active,
    }


@router.get("/api/profiles")
def list_profiles(
    role: Optional[str] = Query(None),
    _user: AuthUser = Depends(get_current_user),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    try:
        query = (
            db.table("profiles")
            .select("id,username,email,full_name,role,is_active,avatar_url,created_at")
            .order("full_name")
        )
        if role:
            query = query.eq("role", role)
        return query.execute().data or []
    except Exception:
        query = db.table("profiles").select("id,email,full_name,role,avatar_url").order("full_name")
        if role:
            query = query.eq("role", role)
        return query.execute().data or []


# ----------------------------------------------------------------------------
# Admin User Management
# ----------------------------------------------------------------------------
@router.get("/api/users")
def admin_list_users(
    role: Optional[str] = Query(None),
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    try:
        query = (
            db.table("profiles")
            .select("id,username,email,full_name,role,is_active,avatar_url,created_at")
            .order("created_at")
        )
        if role:
            query = query.eq("role", role)
        return query.execute().data or []
    except Exception:
        query = db.table("profiles").select("id,email,full_name,role,avatar_url").order("full_name")
        if role:
            query = query.eq("role", role)
        return query.execute().data or []


@router.post("/api/users", status_code=status.HTTP_201_CREATED)
def admin_create_user(
    body: AdminUserCreate,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    username = body.username.strip().lower()
    email = (body.email or f"{username}@sportsportal.com").strip().lower()
    full_name = body.full_name.strip()

    if hasattr(db, "rpc"):
        try:
            res = db.rpc(
                "admin_create_user",
                {
                    "p_username": username,
                    "p_email": email,
                    "p_password": body.password,
                    "p_full_name": full_name,
                    "p_role": body.role.value,
                },
            ).execute()
            created = res.data if isinstance(res.data, dict) else (res.data[0] if res.data else {})
        except Exception as exc:
            msg = _extract_pg_error_message(exc)
            code = status.HTTP_409_CONFLICT if "already" in msg.lower() else status.HTTP_400_BAD_REQUEST
            raise HTTPException(status_code=code, detail=msg) from exc
    else:
        existing = db.table("profiles").select("id,username,email").execute().data or []
        if any(str(p.get("username") or "").lower() == username for p in existing):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Username '{username}' is already taken.")
        if any(str(p.get("email") or "").lower() == email for p in existing):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Email '{email}' is already registered.")
        row = {
            "id": str(uuid4()),
            "username": username,
            "email": email,
            "full_name": full_name,
            "role": body.role.value,
            "is_active": True,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        created = db.table("profiles").insert(row).execute().data[0]

    log_activity(
        db,
        user,
        action="USER_CREATED",
        entity_type="user",
        entity_id=str(created.get("id") or ""),
        summary=f"Created user @{username} ({full_name}) with role '{body.role.value}'",
    )
    return created


@router.patch("/api/users/{user_id}")
def admin_update_user(
    user_id: UUID,
    body: AdminUserUpdate,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    target_id = str(user_id)
    updates = body.model_dump(exclude_unset=True)
    if target_id == user.id:
        if body.role is not None and body.role.value != "admin":
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot demote your own admin account.")
        if body.is_active is False:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot deactivate your own admin account.")

    if hasattr(db, "rpc"):
        try:
            res = db.rpc(
                "admin_update_user",
                {
                    "p_user_id": target_id,
                    "p_username": body.username.strip().lower() if body.username is not None else None,
                    "p_full_name": body.full_name.strip() if body.full_name is not None else None,
                    "p_role": body.role.value if body.role is not None else None,
                    "p_is_active": body.is_active,
                    "p_new_password": body.new_password,
                },
            ).execute()
            updated = res.data if isinstance(res.data, dict) else (res.data[0] if res.data else {})
        except Exception as exc:
            msg = _extract_pg_error_message(exc)
            if "not found" in msg.lower():
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=msg) from exc
            code = status.HTTP_409_CONFLICT if "already" in msg.lower() else status.HTTP_400_BAD_REQUEST
            raise HTTPException(status_code=code, detail=msg) from exc
    else:
        existing_res = db.table("profiles").select("*").eq("id", target_id).limit(1).execute()
        if not existing_res.data:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
        patch: dict[str, Any] = {}
        if body.username is not None:
            uname = body.username.strip().lower()
            others = db.table("profiles").select("id,username").execute().data or []
            if any(str(o["id"]) != target_id and str(o.get("username") or "").lower() == uname for o in others):
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Username '{uname}' is already taken.")
            patch["username"] = uname
        if body.full_name is not None:
            patch["full_name"] = body.full_name.strip()
        if body.role is not None:
            patch["role"] = body.role.value
        if body.is_active is not None:
            patch["is_active"] = body.is_active
        updated = (
            db.table("profiles").update(patch).eq("id", target_id).execute().data[0]
            if patch
            else existing_res.data[0]
        )

    changed_keys = [k for k in updates.keys() if k != "new_password"]
    if body.new_password:
        changed_keys.append("password")
    invalidate_auth_cache(target_id)
    log_activity(
        db,
        user,
        action="USER_UPDATED",
        entity_type="user",
        entity_id=target_id,
        summary=f"Updated user @{updated.get('username', target_id)} ({', '.join(changed_keys) or 'profile'})",
    )
    return updated


@router.delete("/api/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_user(
    user_id: UUID,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    target_id = str(user_id)
    if target_id == user.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot delete your own admin account.")

    existing = db.table("profiles").select("id,username,full_name").eq("id", target_id).limit(1).execute().data or []
    label = f"@{existing[0].get('username')}" if existing and existing[0].get("username") else target_id

    if hasattr(db, "rpc"):
        try:
            db.rpc("admin_delete_user", {"p_user_id": target_id}).execute()
        except Exception as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=_extract_pg_error_message(exc)) from exc
    else:
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
        db.table("profiles").delete().eq("id", target_id).execute()

    invalidate_auth_cache(target_id)
    log_activity(db, user, action="USER_DELETED", entity_type="user", entity_id=target_id, summary=f"Deleted user {label}")


# ----------------------------------------------------------------------------
# Editable Login Page Words & Descriptions (Public Read, Admin Write)
# ----------------------------------------------------------------------------
@router.get("/api/settings/login")
def get_login_settings(db: Any = Depends(get_db)) -> dict[str, Any]:
    rows, available = safe_select_rows(db, "site_settings", lambda q: q.select("*").eq("id", "login_page").limit(1))
    if not available or not rows:
        return dict(DEFAULT_LOGIN_SETTINGS)
    merged = dict(DEFAULT_LOGIN_SETTINGS)
    for k, v in rows[0].items():
        if v is not None:
            merged[k] = v
    return merged


@router.put("/api/settings/login")
def update_login_settings(
    body: LoginSettingsUpdate,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    updates = {k: v.strip() for k, v in body.model_dump(exclude_none=True).items()}
    updates["updated_by"] = user.id
    updates["updated_at"] = datetime.now(timezone.utc).isoformat()

    try:
        existing = db.table("site_settings").select("*").eq("id", "login_page").limit(1).execute().data or []
        if existing:
            saved = db.table("site_settings").update(updates).eq("id", "login_page").execute().data[0]
        else:
            row = {**DEFAULT_LOGIN_SETTINGS, **updates, "id": "login_page"}
            saved = db.table("site_settings").insert(row).execute().data[0]
    except Exception as exc:
        if is_missing_relation_error(exc):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Run database/migrations/20261208_usernames_settings_event_teams.sql to enable editable login settings.",
            ) from exc
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=_extract_pg_error_message(exc)) from exc

    log_activity(
        db,
        user,
        action="LOGIN_SETTINGS_UPDATED",
        entity_type="settings",
        entity_id="login_page",
        summary=f"Updated login portal branding & copy ({saved.get('brand_name', 'SportPulse')})",
    )
    return {**DEFAULT_LOGIN_SETTINGS, **saved}


@router.post("/api/settings/login/reset")
def reset_login_settings(
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    payload = {
        **DEFAULT_LOGIN_SETTINGS,
        "updated_by": user.id,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    try:
        existing = db.table("site_settings").select("id").eq("id", "login_page").limit(1).execute().data or []
        if existing:
            saved = db.table("site_settings").update(payload).eq("id", "login_page").execute().data[0]
        else:
            saved = db.table("site_settings").insert(payload).execute().data[0]
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=_extract_pg_error_message(exc)) from exc

    log_activity(
        db,
        user,
        action="LOGIN_SETTINGS_RESET",
        entity_type="settings",
        entity_id="login_page",
        summary="Reset login portal branding & copy to defaults",
    )
    return {**DEFAULT_LOGIN_SETTINGS, **saved}
