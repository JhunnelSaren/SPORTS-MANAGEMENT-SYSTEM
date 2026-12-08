"""Athletes CRUD & eligibility router."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status

if __package__ and "." in __package__:
    from ..dependencies import (
        AuthUser,
        execute_with_optional_columns,
        fetch_one,
        get_current_user,
        get_db,
        log_activity,
        require_roles,
        safe_select_rows,
    )
    from ..models import AthleteCreate, AthleteUpdate
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent.parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from dependencies import (
        AuthUser,
        execute_with_optional_columns,
        fetch_one,
        get_current_user,
        get_db,
        log_activity,
        require_roles,
        safe_select_rows,
    )
    from models import AthleteCreate, AthleteUpdate

router = APIRouter(tags=["athletes"])


def _next_player_number(db: Any) -> str:
    rows = db.table("athletes").select("id,player_number").execute().data or []
    used = {str(r.get("player_number") or "").upper() for r in rows}
    seq = len(rows) + 1
    while f"PLR-{seq:04d}" in used:
        seq += 1
    return f"PLR-{seq:04d}"


@router.get("/api/athletes")
def list_athletes(
    sport_id: Optional[UUID] = Query(None),
    eligible_only: bool = Query(False),
    search: Optional[str] = Query(None),
    _user: AuthUser = Depends(get_current_user),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    query = db.table("athletes").select("*").order("full_name")
    if sport_id:
        query = query.eq("primary_sport_id", str(sport_id))
    if eligible_only:
        query = query.eq("is_eligible", True).eq("medical_clearance", True)
    rows = query.execute().data or []
    term = (search or "").strip().lower()
    if term:
        rows = [
            a
            for a in rows
            if term in f"{a.get('full_name', '')} {a.get('player_number', '')} {a.get('position', '')}".lower()
        ]
    return rows


@router.post("/api/athletes", status_code=status.HTTP_201_CREATED)
def create_athlete(
    body: AthleteCreate,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    payload = body.model_dump(mode="json")
    existing = db.table("athletes").select("id,player_number").execute().data or []
    if payload.get("player_number"):
        target_num = payload["player_number"].strip().upper()
        payload["player_number"] = target_num
        if any(str(a.get("player_number") or "").upper() == target_num for a in existing):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Player number '{target_num}' is already registered.",
            )
    else:
        payload["player_number"] = _next_player_number(db)

    res = execute_with_optional_columns(
        lambda p: db.table("athletes").insert(p).execute(),
        payload,
        {"player_number", "gender", "status"},
    )
    created = res.data[0]
    log_activity(
        db,
        user,
        action="PLAYER_CREATED",
        entity_type="athlete",
        entity_id=str(created["id"]),
        summary=f"Registered player {created['full_name']} ({created.get('player_number') or 'NO-ID'})",
    )
    return created


@router.patch("/api/athletes/{athlete_id}")
def update_athlete(
    athlete_id: UUID,
    body: AthleteUpdate,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    current = fetch_one(db, "athletes", str(athlete_id), "Athlete")
    updates = body.model_dump(exclude_unset=True, mode="json")
    if updates.get("player_number"):
        target_num = updates["player_number"].strip().upper()
        updates["player_number"] = target_num
        existing = db.table("athletes").select("id,player_number").execute().data or []
        if any(str(a["id"]) != str(athlete_id) and str(a.get("player_number") or "").upper() == target_num for a in existing):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Player number '{target_num}' is already assigned to another athlete.",
            )
    if not updates:
        return current
    res = execute_with_optional_columns(
        lambda p: db.table("athletes").update(p).eq("id", str(athlete_id)).execute(),
        updates,
        {"player_number", "gender", "status"},
    )
    updated = res.data[0] if res.data else current
    log_activity(db, user, "PLAYER_UPDATED", "athlete", str(athlete_id), f"Updated player {updated['full_name']}")
    return updated


@router.delete("/api/athletes/{athlete_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_athlete(
    athlete_id: UUID,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    current = fetch_one(db, "athletes", str(athlete_id), "Athlete")
    db.table("athletes").delete().eq("id", str(athlete_id)).execute()
    log_activity(db, user, "PLAYER_DELETED", "athlete", str(athlete_id), f"Deleted player {current['full_name']}")


@router.get("/api/athletes/{athlete_id}/history")
def get_athlete_history(
    athlete_id: UUID,
    _user: AuthUser = Depends(get_current_user),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    athlete = fetch_one(db, "athletes", str(athlete_id), "Athlete")
    rosters = db.table("team_rosters").select("*").eq("athlete_id", str(athlete_id)).execute().data or []
    team_ids = [str(r["team_id"]) for r in rosters]
    teams = {str(t["id"]): t for t in (db.table("teams").select("id,name,short_code,sport_id").execute().data or [])}

    att_rows, _ = safe_select_rows(db, "attendance", lambda q: q.select("*").eq("player_id", str(athlete_id)))
    stat_rows, _ = safe_select_rows(db, "player_statistics", lambda q: q.select("*").eq("player_id", str(athlete_id)))

    total_points = sum(int(s.get("points") or 0) for s in stat_rows)
    total_assists = sum(int(s.get("assists") or 0) for s in stat_rows)
    total_fouls = sum(int(s.get("fouls") or 0) for s in stat_rows)
    total_minutes = sum(int(s.get("minutes_played") or 0) for s in stat_rows)

    return {
        "athlete": athlete,
        "teams": [teams[tid] for tid in team_ids if tid in teams],
        "attendance_summary": {
            "total": len(att_rows),
            "PRESENT": sum(1 for a in att_rows if a.get("status") == "PRESENT"),
            "ABSENT": sum(1 for a in att_rows if a.get("status") == "ABSENT"),
            "EXCUSED": sum(1 for a in att_rows if a.get("status") == "EXCUSED"),
        },
        "attendance": att_rows,
        "statistics_summary": {
            "games_played": len(stat_rows),
            "total_points": total_points,
            "total_assists": total_assists,
            "total_fouls": total_fouls,
            "total_minutes": total_minutes,
        },
        "statistics": stat_rows,
    }
