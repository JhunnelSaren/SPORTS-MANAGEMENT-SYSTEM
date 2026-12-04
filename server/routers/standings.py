"""Automated standings and leaderboards router."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query

if __package__ and "." in __package__:
    from ..dependencies import fetch_one, get_db
    from ..services.scoring_engine import calculate_standings
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent.parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from dependencies import fetch_one, get_db
    from services.scoring_engine import calculate_standings

router = APIRouter(tags=["standings"])


@router.get("/api/standings/{sport_id}")
def get_sport_standings(
    sport_id: UUID,
    tournament_id: Optional[UUID] = Query(None),
    division: Optional[str] = Query(None),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    sport = fetch_one(db, "sports", str(sport_id), "Sport")

    t_query = db.table("teams").select("*").eq("sport_id", str(sport_id))
    m_query = db.table("matches").select("*").eq("sport_id", str(sport_id))
    if tournament_id:
        t_query = t_query.eq("tournament_id", str(tournament_id))
        m_query = m_query.eq("tournament_id", str(tournament_id))
    if division:
        t_query = t_query.eq("division", division)
        m_query = m_query.eq("division", division)

    teams = t_query.execute().data or []
    matches = m_query.execute().data or []
    match_ids = [str(m["id"]) for m in matches]
    participants = (
        db.table("match_participants").select("*").in_("match_id", match_ids).execute().data or []
        if match_ids
        else []
    )

    athletes_by_id: dict[str, dict[str, Any]] = {}
    athlete_ids = list({str(p["athlete_id"]) for p in participants if p.get("athlete_id")})
    if athlete_ids:
        try:
            athletes = db.table("athletes").select("id,full_name,division,jersey_number").in_("id", athlete_ids).execute().data or []
            athletes_by_id = {str(a["id"]): a for a in athletes}
        except Exception:
            athletes_by_id = {}

    return calculate_standings(
        sport=sport,
        teams=teams,
        matches=matches,
        participants=participants,
        athletes_by_id=athletes_by_id,
    )
