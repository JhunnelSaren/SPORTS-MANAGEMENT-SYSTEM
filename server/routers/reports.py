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
    from ..dependencies import AuthUser, get_current_user, get_db, slugify
    from .athletes import list_athletes
    from .matches import list_matches
    from .standings import get_sport_standings
    from .tabulation import PALARO_POINT_SYSTEMS, build_tabulation_summary
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent.parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from dependencies import AuthUser, get_current_user, get_db, slugify
    from routers.athletes import list_athletes
    from routers.matches import list_matches
    from routers.standings import get_sport_standings
    from routers.tabulation import PALARO_POINT_SYSTEMS, build_tabulation_summary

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
    headers = ["ID", "Full Name", "Email", "Jersey #", "Position", "Primary Sport", "Division", "Medical Clearance", "Eligible"]
    rows = [
        [
            a["id"],
            a["full_name"],
            a.get("email") or "",
            a.get("jersey_number") if a.get("jersey_number") is not None else "",
            a.get("position") or "",
            sports_map.get(str(a.get("primary_sport_id") or ""), ""),
            a.get("division") or "",
            "Yes" if a.get("medical_clearance") else "No",
            "Yes" if a.get("is_eligible") else "No",
        ]
        for a in athletes
    ]
    return _csv_stream_response("athletes-roster.csv", headers, rows)


@router.get("/api/reports/tabulation.csv")
def export_tabulation_csv(
    tournament_id: Optional[UUID] = Query(None),
    db: Any = Depends(get_db),
) -> StreamingResponse:
    summary = build_tabulation_summary(db, tournament_id=tournament_id)
    delegations = summary["delegations"]
    headers = ["Category", "Sports Event", *[d["name"] for d in delegations]]

    rows: list[list[Any]] = []
    for ev in summary["events"]:
        tier_label = PALARO_POINT_SYSTEMS.get(ev["event_tier"], {}).get("label", ev["event_tier"]).upper()
        scores = ev.get("scores") or {}
        row = [
            tier_label,
            ev["name"],
            *[scores.get(str(d["id"]), {}).get("points", "") or "" for d in delegations],
        ]
        rows.append(row)

    by_id = {str(r["delegation_id"]): r for r in summary["leaderboard"]}
    rows.append(["SUMMARY", "TOTAL POINTS", *[by_id.get(str(d["id"]), {}).get("total_points", 0) for d in delegations]])
    rows.append(["SUMMARY", "OVERALL RANK", *[by_id.get(str(d["id"]), {}).get("rank", "") for d in delegations]])
    return _csv_stream_response("palaro-overall-tabulation.csv", headers, rows)
