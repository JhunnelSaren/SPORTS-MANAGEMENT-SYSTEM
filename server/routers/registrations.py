"""Tournament team registration & admin approval workflow router."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status

if __package__ and "." in __package__:
    from ..dependencies import (
        AuthUser,
        fetch_one,
        get_db,
        log_activity,
        raise_for_db_error,
        require_roles,
        safe_select_rows,
    )
    from ..models import RegistrationCreate, RegistrationReviewRequest
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent.parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from dependencies import (
        AuthUser,
        fetch_one,
        get_db,
        log_activity,
        raise_for_db_error,
        require_roles,
        safe_select_rows,
    )
    from models import RegistrationCreate, RegistrationReviewRequest

router = APIRouter(tags=["registrations"])


@router.get("/api/registrations")
def list_registrations(
    tournament_id: Optional[UUID] = Query(None),
    team_id: Optional[UUID] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    rows, available = safe_select_rows(
        db,
        "tournament_registrations",
        lambda q: q.select("*").order("registration_date", desc=True),
    )
    if not available:
        return []

    teams_by_id = {str(t["id"]): t for t in (db.table("teams").select("*").execute().data or [])}
    tournaments_by_id = {str(t["id"]): t for t in (db.table("tournaments").select("*").execute().data or [])}
    sports_by_id = {str(s["id"]): s for s in (db.table("sports").select("*").execute().data or [])}

    counts: dict[str, int] = {}
    for r in db.table("team_rosters").select("team_id,is_active").eq("is_active", True).execute().data or []:
        tid = str(r["team_id"])
        counts[tid] = counts.get(tid, 0) + 1

    target_status = (status_filter or "").strip().upper()
    results: list[dict[str, Any]] = []
    for row in rows:
        if tournament_id and str(row.get("tournament_id")) != str(tournament_id):
            continue
        if team_id and str(row.get("team_id")) != str(team_id):
            continue
        if target_status and str(row.get("status", "")).upper() != target_status:
            continue

        team = teams_by_id.get(str(row.get("team_id")), {})
        tournament = tournaments_by_id.get(str(row.get("tournament_id")), {})
        sport = sports_by_id.get(str(team.get("sport_id") or tournament.get("sport_id") or ""), {})
        enriched = dict(row)
        enriched["team_name"] = team.get("name", "Team")
        enriched["team_short_code"] = team.get("short_code", "")
        enriched["division"] = team.get("division", "")
        enriched["roster_count"] = counts.get(str(row.get("team_id")), 0)
        enriched["sport_id"] = team.get("sport_id") or tournament.get("sport_id")
        enriched["sport_name"] = sport.get("name", "")
        enriched["tournament_name"] = tournament.get("name", "Tournament")
        results.append(enriched)
    return results


@router.post("/api/registrations", status_code=status.HTTP_201_CREATED)
def create_registration(
    body: RegistrationCreate,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    tournament = fetch_one(db, "tournaments", str(body.tournament_id), "Tournament")
    team = fetch_one(db, "teams", str(body.team_id), "Team")

    existing, available = safe_select_rows(
        db,
        "tournament_registrations",
        lambda q: q.select("*").eq("tournament_id", str(body.tournament_id)).eq("team_id", str(body.team_id)),
    )
    if not available:
        try:
            db.table("tournament_registrations").select("id").limit(1).execute()
        except Exception as exc:
            raise_for_db_error(exc)
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Team '{team['name']}' already has a registration for '{tournament['name']}'.",
        )

    initial_status = "APPROVED" if user.role == "admin" else "PENDING"
    payload = {
        "tournament_id": str(body.tournament_id),
        "team_id": str(body.team_id),
        "status": initial_status,
        "reviewed_by": user.id if initial_status == "APPROVED" else None,
        "notes": body.notes,
    }
    try:
        res = db.table("tournament_registrations").insert(payload).execute()
    except Exception as exc:
        raise_for_db_error(exc)
    row = res.data[0]
    row["team_name"] = team.get("name", "Team")
    row["tournament_name"] = tournament.get("name", "Tournament")
    log_activity(
        db,
        user,
        action="TEAM_REGISTERED",
        entity_type="tournament_registration",
        entity_id=str(row["id"]),
        summary=f"Registered {team['name']} for {tournament['name']} ({initial_status})",
    )
    return row


@router.patch("/api/registrations/{registration_id}")
def review_registration(
    registration_id: UUID,
    body: RegistrationReviewRequest,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    try:
        existing = db.table("tournament_registrations").select("*").eq("id", str(registration_id)).limit(1).execute()
    except Exception as exc:
        raise_for_db_error(exc)
    if not existing.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Registration not found.")
    current = existing.data[0]

    updates = {
        "status": body.status,
        "reviewed_by": user.id,
        "notes": body.notes if body.notes is not None else current.get("notes"),
    }
    res = db.table("tournament_registrations").update(updates).eq("id", str(registration_id)).execute()
    updated = res.data[0] if res.data else {**current, **updates}

    if body.status == "APPROVED":
        db.table("teams").update({"status": "active"}).eq("id", str(current["team_id"])).execute()
    elif body.status == "PENDING":
        db.table("teams").update({"status": "pending"}).eq("id", str(current["team_id"])).execute()

    log_activity(
        db,
        user,
        action="REGISTRATION_REVIEWED",
        entity_type="tournament_registration",
        entity_id=str(registration_id),
        summary=f"Set team registration status to {body.status}",
        reason=body.notes,
    )
    return updated


@router.delete("/api/registrations/{registration_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_registration(
    registration_id: UUID,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    try:
        existing = db.table("tournament_registrations").select("*").eq("id", str(registration_id)).limit(1).execute()
    except Exception as exc:
        raise_for_db_error(exc)
    if not existing.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Registration not found.")
    row = existing.data[0]
    db.table("tournament_registrations").delete().eq("id", str(registration_id)).execute()
    log_activity(
        db,
        user,
        action="REGISTRATION_REMOVED",
        entity_type="tournament_registration",
        entity_id=str(registration_id),
        summary=f"Removed tournament registration for team {row.get('team_id')}",
    )
