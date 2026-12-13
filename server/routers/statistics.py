"""Player per-game statistics & career averages router."""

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
        get_db,
        log_activity,
        raise_for_db_error,
        require_roles,
        safe_select_rows,
    )
    from ..models import PlayerStatBulkRequest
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
    from models import PlayerStatBulkRequest

router = APIRouter(tags=["statistics"])


def _enrich_stats(rows: list[dict[str, Any]], db: Any) -> list[dict[str, Any]]:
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
        enriched.append(item)
    return enriched


@router.get("/api/statistics")
def list_statistics(
    game_id: Optional[UUID] = Query(None),
    player_id: Optional[UUID] = Query(None),
    athlete_id: Optional[UUID] = Query(None),
    team_id: Optional[UUID] = Query(None),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    rows, available = safe_select_rows(
        db,
        "player_statistics",
        lambda q: q.select("*").order("points", desc=True),
    )
    if not available:
        return []

    target_player = str(player_id or athlete_id) if (player_id or athlete_id) else None
    filtered: list[dict[str, Any]] = []
    for row in rows:
        if game_id and str(row.get("game_id")) != str(game_id):
            continue
        if target_player and str(row.get("player_id")) != target_player:
            continue
        if team_id and str(row.get("team_id")) != str(team_id):
            continue
        filtered.append(row)
    return _enrich_stats(filtered, db)


@router.get("/api/statistics/leaderboard")
def statistics_leaderboard(
    sport_id: Optional[UUID] = Query(None),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    rows, available = safe_select_rows(db, "player_statistics", lambda q: q.select("*"))
    if not available:
        return []

    athletes = {str(a["id"]): a for a in (db.table("athletes").select("*").execute().data or [])}
    matches = {str(m["id"]): m for m in (db.table("matches").select("id,sport_id").execute().data or [])}
    teams = {str(t["id"]): t for t in (db.table("teams").select("id,name,short_code").execute().data or [])}

    agg: dict[str, dict[str, Any]] = {}
    for row in rows:
        match = matches.get(str(row.get("game_id") or ""), {})
        if sport_id and str(match.get("sport_id") or "") != str(sport_id):
            continue
        pid = str(row.get("player_id") or "")
        if not pid:
            continue
        athlete = athletes.get(pid, {})
        team = teams.get(str(row.get("team_id") or ""), {})
        bucket = agg.setdefault(
            pid,
            {
                "player_id": pid,
                "athlete_id": pid,
                "player_number": athlete.get("player_number", ""),
                "player_name": athlete.get("full_name", "Player"),
                "jersey_number": athlete.get("jersey_number"),
                "position": athlete.get("position", ""),
                "team_name": team.get("name", ""),
                "games_played": 0,
                "total_points": 0,
                "total_assists": 0,
                "total_fouls": 0,
                "total_minutes": 0,
            },
        )
        bucket["games_played"] += 1
        bucket["total_points"] += int(row.get("points") or 0)
        bucket["total_assists"] += int(row.get("assists") or 0)
        bucket["total_fouls"] += int(row.get("fouls") or 0)
        bucket["total_minutes"] += int(row.get("minutes_played") or 0)

    leaderboard = list(agg.values())
    for item in leaderboard:
        gp = max(item["games_played"], 1)
        item["ppg"] = round(item["total_points"] / gp, 1)
        item["apg"] = round(item["total_assists"] / gp, 1)
    leaderboard.sort(key=lambda r: (-r["total_points"], -r["total_assists"], r["total_fouls"], r["player_name"]))
    for idx, item in enumerate(leaderboard, start=1):
        item["rank"] = idx
    return leaderboard


@router.put("/api/statistics/game/{game_id}")
def upsert_game_statistics(
    game_id: UUID,
    body: PlayerStatBulkRequest,
    user: AuthUser = Depends(require_roles("admin", "scorekeeper")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    fetch_one(db, "matches", str(game_id), "Match")
    existing_rows, available = safe_select_rows(
        db,
        "player_statistics",
        lambda q: q.select("*").eq("game_id", str(game_id)),
    )
    if not available:
        try:
            db.table("player_statistics").select("id").limit(1).execute()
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
            "points": int(entry.points),
            "assists": int(entry.assists),
            "fouls": int(entry.fouls),
            "minutes_played": int(entry.minutes_played),
            "extra_stats": entry.extra_stats,
            "recorded_by": user.id,
            "recorded_at": now_iso,
        }
        if pid in existing_by_player:
            res = db.table("player_statistics").update(payload).eq("id", str(existing_by_player[pid]["id"])).execute()
            saved.append(res.data[0] if res.data else {**existing_by_player[pid], **payload})
        else:
            res = db.table("player_statistics").insert(payload).execute()
            saved.append(res.data[0])

    log_activity(
        db,
        user,
        action="PLAYER_STATS_RECORDED",
        entity_type="player_statistics",
        entity_id=str(game_id),
        summary=f"Saved box score statistics for {len(saved)} players in match {game_id}",
    )
    return {
        "game_id": str(game_id),
        "entries": _enrich_stats(saved, db),
    }


@router.delete("/api/statistics/{stat_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_player_stat(
    stat_id: UUID,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    rows, available = safe_select_rows(
        db,
        "player_statistics",
        lambda q: q.select("*").eq("id", str(stat_id)).limit(1),
    )
    if not available or not rows:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Player statistics record not found.")
    db.table("player_statistics").delete().eq("id", str(stat_id)).execute()
    log_activity(
        db,
        user,
        action="PLAYER_STATS_DELETED",
        entity_type="player_statistics",
        entity_id=str(stat_id),
        summary=f"Deleted player box score stat {stat_id}",
    )
