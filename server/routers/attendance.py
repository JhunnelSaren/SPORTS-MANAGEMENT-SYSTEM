"""Game attendance tracking router."""

from __future__ import annotations

import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status

if __package__ and "." in __package__:
    from ..dependencies import (
        AuthUser,
        fetch_one,
        get_current_user,
        get_db,
        log_activity,
        raise_for_db_error,
        require_roles,
        safe_select_rows,
    )
    from ..models import AttendanceBulkRequest
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent.parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from dependencies import (
        AuthUser,
        fetch_one,
        get_current_user,
        get_db,
        log_activity,
        raise_for_db_error,
        require_roles,
        safe_select_rows,
    )
    from models import AttendanceBulkRequest

router = APIRouter(tags=["attendance"])


def _enrich_attendance(rows: list[dict[str, Any]], db: Any) -> list[dict[str, Any]]:
    athletes = {str(a["id"]): a for a in (db.table("athletes").select("*").execute().data or [])}
    teams = {str(t["id"]): t for t in (db.table("teams").select("id,name,short_code").execute().data or [])}
    enriched: list[dict[str, Any]] = []
    for row in rows:
        pid = str(row.get("player_id") or "")
        athlete = athletes.get(pid, {})
        team = teams.get(str(row.get("team_id") or ""), {})
        item = dict(row)
        item["athlete_id"] = pid
        item["player_name"] = athlete.get("full_name", "Player")
        item["player_number"] = athlete.get("player_number", "")
        item["jersey_number"] = athlete.get("jersey_number")
        item["team_name"] = team.get("name", "")
        item["remarks"] = item.get("notes")
        enriched.append(item)
    return enriched


@router.get("/api/attendance")
def list_attendance(
    game_id: Optional[UUID] = Query(None),
    player_id: Optional[UUID] = Query(None),
    athlete_id: Optional[UUID] = Query(None),
    team_id: Optional[UUID] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    _user: AuthUser = Depends(get_current_user),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    rows, available = safe_select_rows(
        db,
        "attendance",
        lambda q: q.select("*").order("recorded_at", desc=True),
    )
    if not available:
        return []

    target_player = str(player_id or athlete_id) if (player_id or athlete_id) else None
    target_status = (status_filter or "").strip().upper()
    filtered: list[dict[str, Any]] = []
    for row in rows:
        if game_id and str(row.get("game_id")) != str(game_id):
            continue
        if target_player and str(row.get("player_id")) != target_player:
            continue
        if team_id and str(row.get("team_id")) != str(team_id):
            continue
        if target_status and str(row.get("status", "")).upper() != target_status:
            continue
        filtered.append(row)
    return _enrich_attendance(filtered, db)


@router.put("/api/attendance/game/{game_id}")
def upsert_game_attendance(
    game_id: UUID,
    body: AttendanceBulkRequest,
    user: AuthUser = Depends(require_roles("admin", "scorekeeper")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    fetch_one(db, "matches", str(game_id), "Match")
    existing_rows, available = safe_select_rows(
        db,
        "attendance",
        lambda q: q.select("*").eq("game_id", str(game_id)),
    )
    if not available:
        try:
            db.table("attendance").select("id").limit(1).execute()
        except Exception as exc:
            raise_for_db_error(exc)

    existing_by_player = {str(r["player_id"]): r for r in existing_rows}
    now_iso = datetime.now(timezone.utc).isoformat()
    saved: list[dict[str, Any]] = []

    for entry in body.entries:
        pid = str(entry.player_id)
        payload = {
            "game_id": str(game_id),
            "player_id": pid,
            "team_id": str(entry.team_id) if entry.team_id else None,
            "status": entry.status,
            "notes": entry.notes,
            "recorded_by": user.id,
            "recorded_at": now_iso,
        }
        if pid in existing_by_player:
            res = db.table("attendance").update(payload).eq("id", str(existing_by_player[pid]["id"])).execute()
            saved.append(res.data[0] if res.data else {**existing_by_player[pid], **payload})
        else:
            res = db.table("attendance").insert(payload).execute()
            saved.append(res.data[0])

    summary_counts = {
        "PRESENT": sum(1 for r in saved if r.get("status") == "PRESENT"),
        "ABSENT": sum(1 for r in saved if r.get("status") == "ABSENT"),
        "EXCUSED": sum(1 for r in saved if r.get("status") == "EXCUSED"),
    }
    log_activity(
        db,
        user,
        action="ATTENDANCE_RECORDED",
        entity_type="attendance",
        entity_id=str(game_id),
        summary=f"Saved attendance for {len(saved)} players ({summary_counts['PRESENT']} present, {summary_counts['ABSENT']} absent, {summary_counts['EXCUSED']} excused)",
    )
    return {
        "game_id": str(game_id),
        "counts": summary_counts,
        "entries": _enrich_attendance(saved, db),
    }


@router.delete("/api/attendance/{attendance_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_attendance_record(
    attendance_id: UUID,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    rows, available = safe_select_rows(
        db,
        "attendance",
        lambda q: q.select("*").eq("id", str(attendance_id)).limit(1),
    )
    if not available or not rows:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Attendance record not found.")
    db.table("attendance").delete().eq("id", str(attendance_id)).execute()
    log_activity(
        db,
        user,
        action="ATTENDANCE_DELETED",
        entity_type="attendance",
        entity_id=str(attendance_id),
        summary=f"Deleted attendance entry {attendance_id}",
    )
