"""CSV report exports router."""

from __future__ import annotations

import csv
import io
import sys
from pathlib import Path
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse

if __package__ and "." in __package__:
    from ..dependencies import AuthUser, get_current_user, get_db, require_roles, slugify
    from .athletes import list_athletes
    from .attendance import list_attendance
    from .audit import list_audit_logs
    from .matches import list_matches
    from .standings import get_sport_standings
    from .statistics import statistics_leaderboard
    from .teams import list_teams
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent.parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from dependencies import AuthUser, get_current_user, get_db, require_roles, slugify
    from routers.athletes import list_athletes
    from routers.attendance import list_attendance
    from routers.audit import list_audit_logs
    from routers.matches import list_matches
    from routers.standings import get_sport_standings
    from routers.statistics import statistics_leaderboard
    from routers.teams import list_teams

router = APIRouter(tags=["reports"])


def _csv_stream_response(filename: str, headers: list[str], rows: list[list[Any]]) -> StreamingResponse:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(headers)
    writer.writerows(rows)
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/api/reports/standings.csv")
def export_standings_csv(
    sport_id: UUID = Query(...),
    tournament_id: Optional[UUID] = Query(None),
    division: Optional[str] = Query(None),
    db: Any = Depends(get_db),
) -> StreamingResponse:
    standings = get_sport_standings(sport_id=sport_id, tournament_id=tournament_id, division=division, db=db)
    slug = slugify(standings.get("sport_name") or "sport")
    if standings["mode"] == "leaderboard":
        headers = ["Rank", "Competitor", "Events", "Gold", "Silver", "Bronze", "Best Mark", "Total Points"]
        rows = [
            [
                r["rank"],
                r["name"],
                r["events_competed"],
                r["gold"],
                r["silver"],
                r["bronze"],
                r["best_display"],
                r["total_points"],
            ]
            for r in standings["rows"]
        ]
    else:
        headers = ["Rank", "Team", "Code", "Division", "Played", "Wins", "Draws", "Losses", "PF", "PA", "Diff", "Points"]
        rows = [
            [
                r["rank"],
                r["team_name"],
                r["short_code"],
                r["division"],
                r["played"],
                r["wins"],
                r["draws"],
                r["losses"],
                r["points_for"],
                r["points_against"],
                r["diff"],
                r["standings_points"],
            ]
            for r in standings["rows"]
        ]
    return _csv_stream_response(f"{slug}-standings.csv", headers, rows)


@router.get("/api/reports/schedule.csv")
def export_schedule_csv(
    sport_id: Optional[UUID] = Query(None),
    tournament_id: Optional[UUID] = Query(None),
    db: Any = Depends(get_db),
) -> StreamingResponse:
    matches = list_matches(tournament_id=tournament_id, sport_id=sport_id, status_filter=None, db=db)
    sports_map = {str(s["id"]): s["name"] for s in (db.table("sports").select("id,name").execute().data or [])}
    teams_map = {str(t["id"]): t["name"] for t in (db.table("teams").select("id,name").execute().data or [])}
    venues_map = {str(v["id"]): v["name"] for v in (db.table("venues").select("id,name").execute().data or [])}

    headers = [
        "Match ID",
        "Sport",
        "Division",
        "Format",
        "Slot",
        "Team A",
        "Team B",
        "Venue",
        "Start (UTC)",
        "End (UTC)",
        "Status",
        "Winner",
    ]
    rows = [
        [
            m["id"],
            sports_map.get(str(m["sport_id"]), m["sport_id"]),
            m.get("division", ""),
            m.get("match_format", ""),
            m.get("bracket_slot") or f"R{m.get('round_number', 1)}-M{m.get('match_number', 1)}",
            teams_map.get(str(m.get("team_a_id") or ""), "Heat / TBD"),
            teams_map.get(str(m.get("team_b_id") or ""), "Heat / TBD"),
            venues_map.get(str(m.get("venue_id") or ""), "Unassigned"),
            m.get("scheduled_start", ""),
            m.get("scheduled_end", ""),
            m.get("status", ""),
            "Draw" if m.get("is_draw") else teams_map.get(str(m.get("winner_team_id") or ""), ""),
        ]
        for m in matches
    ]
    return _csv_stream_response("tournament-schedule.csv", headers, rows)


@router.get("/api/reports/athletes.csv")
def export_athletes_csv(
    sport_id: Optional[UUID] = Query(None),
    _user: AuthUser = Depends(get_current_user),
    db: Any = Depends(get_db),
) -> StreamingResponse:
    athletes = list_athletes(sport_id=sport_id, eligible_only=False, db=db)
    sports_map = {str(s["id"]): s["name"] for s in (db.table("sports").select("id,name").execute().data or [])}
    headers = ["ID", "Player #", "Full Name", "Email", "Jersey #", "Position", "Primary Sport", "Division", "Status", "Eligible"]
    rows = [
        [
            a["id"],
            a.get("player_number") or "",
            a["full_name"],
            a.get("email") or "",
            a.get("jersey_number") if a.get("jersey_number") is not None else "",
            a.get("position") or "",
            sports_map.get(str(a.get("primary_sport_id") or ""), ""),
            a.get("division") or "",
            a.get("status") or "ACTIVE",
            "Yes" if a.get("is_eligible") else "No",
        ]
        for a in athletes
    ]
    return _csv_stream_response("athletes-roster.csv", headers, rows)


@router.get("/api/reports/teams.csv")
def export_teams_csv(
    tournament_id: Optional[UUID] = Query(None),
    sport_id: Optional[UUID] = Query(None),
    _user: AuthUser = Depends(get_current_user),
    db: Any = Depends(get_db),
) -> StreamingResponse:
    teams = list_teams(tournament_id=tournament_id, sport_id=sport_id, division=None, db=db)
    sports_map = {str(s["id"]): s["name"] for s in (db.table("sports").select("id,name").execute().data or [])}
    headers = ["ID", "Team Name", "Code", "Sport", "Division", "Roster Count", "Status"]
    rows = [
        [
            t["id"],
            t.get("name", ""),
            t.get("short_code", ""),
            sports_map.get(str(t.get("sport_id") or ""), ""),
            t.get("division", ""),
            t.get("roster_count", 0),
            t.get("status", ""),
        ]
        for t in teams
    ]
    return _csv_stream_response("teams-directory.csv", headers, rows)


@router.get("/api/reports/attendance.csv")
def export_attendance_csv(
    game_id: Optional[UUID] = Query(None),
    user: AuthUser = Depends(get_current_user),
    db: Any = Depends(get_db),
) -> StreamingResponse:
    entries = list_attendance(
        game_id=game_id,
        player_id=None,
        athlete_id=None,
        team_id=None,
        status_filter=None,
        _user=user,
        db=db,
    )
    headers = ["Game ID", "Player Number", "Player Name", "Team", "Status", "Notes", "Recorded At"]
    rows = [
        [
            e.get("game_id", ""),
            e.get("player_number", ""),
            e.get("player_name", ""),
            e.get("team_name", ""),
            e.get("status", ""),
            e.get("notes") or "",
            e.get("recorded_at") or "",
        ]
        for e in entries
    ]
    return _csv_stream_response("game-attendance.csv", headers, rows)


@router.get("/api/reports/statistics.csv")
def export_statistics_csv(
    sport_id: Optional[UUID] = Query(None),
    _user: AuthUser = Depends(get_current_user),
    db: Any = Depends(get_db),
) -> StreamingResponse:
    leaders = statistics_leaderboard(sport_id=sport_id, db=db)
    headers = ["Rank", "Player Number", "Player Name", "Team", "GP", "Points", "Assists", "Fouls", "Minutes", "PPG", "APG"]
    rows = [
        [
            r.get("rank", ""),
            r.get("player_number", ""),
            r.get("player_name", ""),
            r.get("team_name", ""),
            r.get("games_played", 0),
            r.get("total_points", 0),
            r.get("total_assists", 0),
            r.get("total_fouls", 0),
            r.get("total_minutes", 0),
            r.get("ppg", 0),
            r.get("apg", 0),
        ]
        for r in leaders
    ]
    return _csv_stream_response("player-statistics-leaderboard.csv", headers, rows)


@router.get("/api/reports/audit.csv")
def export_audit_csv(
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> StreamingResponse:
    logs = list_audit_logs(entity_type=None, action=None, actor_role=None, search=None, limit=500, _user=user, db=db)
    headers = ["Timestamp", "Actor", "Role", "Action", "Entity Type", "Entity ID", "Summary", "Reason"]
    rows = [
        [
            l.get("created_at", ""),
            l.get("actor_name", ""),
            l.get("actor_role", ""),
            l.get("action", ""),
            l.get("entity_type", ""),
            l.get("entity_id", ""),
            l.get("summary", ""),
            l.get("reason") or "",
        ]
        for l in logs
    ]
    return _csv_stream_response("activity-audit-log.csv", headers, rows)
