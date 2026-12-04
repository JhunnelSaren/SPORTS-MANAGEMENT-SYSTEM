"""Matches CRUD, schedule conflict checking, and bracket/heat generators router."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status

if __package__ and "." in __package__:
    from ..dependencies import (
        AuthUser,
        ensure_team_roster_ready,
        fetch_one,
        get_db,
        get_match_participants_map,
        require_roles,
    )
    from ..models import (
        ConflictCheckRequest,
        EliminationGenerateRequest,
        HeatGenerateRequest,
        MatchCreate,
        MatchUpdate,
        RoundRobinGenerateRequest,
    )
    from ..services.scheduler import (
        check_schedule_conflicts,
        generate_heat_matches,
        generate_round_robin_matches,
        generate_single_elimination_matches,
        parse_iso_datetime,
    )
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent.parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from dependencies import (
        AuthUser,
        ensure_team_roster_ready,
        fetch_one,
        get_db,
        get_match_participants_map,
        require_roles,
    )
    from models import (
        ConflictCheckRequest,
        EliminationGenerateRequest,
        HeatGenerateRequest,
        MatchCreate,
        MatchUpdate,
        RoundRobinGenerateRequest,
    )
    from services.scheduler import (
        check_schedule_conflicts,
        generate_heat_matches,
        generate_round_robin_matches,
        generate_single_elimination_matches,
        parse_iso_datetime,
    )

router = APIRouter(tags=["matches"])


@router.get("/api/matches")
def list_matches(
    tournament_id: Optional[UUID] = Query(None),
    sport_id: Optional[UUID] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    query = db.table("matches").select("*").order("scheduled_start")
    if tournament_id:
        query = query.eq("tournament_id", str(tournament_id))
    if sport_id:
        query = query.eq("sport_id", str(sport_id))
    if status_filter:
        query = query.eq("status", status_filter)
    matches = query.execute().data or []

    match_ids = [str(m["id"]) for m in matches]
    mp_map = get_match_participants_map(db, match_ids)
    for m in matches:
        m["participants"] = mp_map.get(str(m["id"]), [])
    return matches


@router.post("/api/matches/check-conflicts")
def preflight_conflict_check(
    body: ConflictCheckRequest,
    _user: AuthUser = Depends(require_roles("admin", "coach", "scorekeeper")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    existing = db.table("matches").select("*").execute().data or []
    mp_map = get_match_participants_map(db, [str(m["id"]) for m in existing])
    conflicts = check_schedule_conflicts(
        existing_matches=existing,
        venue_id=str(body.venue_id) if body.venue_id else None,
        scheduled_start=body.scheduled_start,
        scheduled_end=body.scheduled_end,
        team_ids=[str(t) for t in body.team_ids],
        athlete_ids=[str(a) for a in body.athlete_ids],
        exclude_match_id=str(body.exclude_match_id) if body.exclude_match_id else None,
        participants_by_match=mp_map,
    )
    return {"has_conflicts": len(conflicts) > 0, "conflicts": conflicts}


@router.post("/api/matches", status_code=status.HTTP_201_CREATED)
def create_match(
    body: MatchCreate,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    sport = fetch_one(db, "sports", str(body.sport_id), "Sport")
    if body.venue_id:
        venue = fetch_one(db, "venues", str(body.venue_id), "Venue")
        if venue.get("status") == "maintenance":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Venue '{venue['name']}' is under maintenance.",
            )

    team_ids = [str(t) for t in (body.team_a_id, body.team_b_id) if t]
    for tid in team_ids:
        ensure_team_roster_ready(db, tid, sport)

    p_teams = [str(p.team_id) for p in body.participants if p.team_id]
    p_athletes = [str(p.athlete_id) for p in body.participants if p.athlete_id]
    all_team_ids = list(dict.fromkeys(team_ids + p_teams))

    existing = db.table("matches").select("*").execute().data or []
    mp_map = get_match_participants_map(db, [str(m["id"]) for m in existing])
    conflicts = check_schedule_conflicts(
        existing_matches=existing,
        venue_id=str(body.venue_id) if body.venue_id else None,
        scheduled_start=body.scheduled_start,
        scheduled_end=body.scheduled_end,
        team_ids=all_team_ids,
        athlete_ids=p_athletes,
        participants_by_match=mp_map,
    )
    if conflicts:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "message": "Schedule conflict detected: venue or competitor is already booked during this time window.",
                "conflicts": conflicts,
            },
        )

    match_row = {
        "tournament_id": str(body.tournament_id),
        "sport_id": str(body.sport_id),
        "venue_id": str(body.venue_id) if body.venue_id else None,
        "division": body.division,
        "match_format": body.match_format.value,
        "round_number": body.round_number,
        "match_number": body.match_number,
        "bracket_slot": body.bracket_slot,
        "team_a_id": str(body.team_a_id) if body.team_a_id else None,
        "team_b_id": str(body.team_b_id) if body.team_b_id else None,
        "scheduled_start": parse_iso_datetime(body.scheduled_start).isoformat(),
        "scheduled_end": parse_iso_datetime(body.scheduled_end).isoformat(),
        "status": "scheduled",
        "score_details": {},
        "notes": body.notes,
    }
    created = db.table("matches").insert(match_row).execute().data[0]

    inserted_parts: list[dict[str, Any]] = []
    if body.participants:
        part_rows = [
            {
                "match_id": created["id"],
                "team_id": str(p.team_id) if p.team_id else None,
                "athlete_id": str(p.athlete_id) if p.athlete_id else None,
                "lane_or_order": p.lane_or_order or idx,
                "status": "registered",
            }
            for idx, p in enumerate(body.participants, start=1)
        ]
        inserted_parts = db.table("match_participants").insert(part_rows).execute().data or []

    created["participants"] = inserted_parts
    return created


@router.patch("/api/matches/{match_id}")
def update_match(
    match_id: UUID,
    body: MatchUpdate,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    current = fetch_one(db, "matches", str(match_id), "Match")
    updates = body.model_dump(exclude_unset=True, mode="json")

    new_start = parse_iso_datetime(updates.get("scheduled_start", current["scheduled_start"]))
    new_end = parse_iso_datetime(updates.get("scheduled_end", current["scheduled_end"]))
    if new_end <= new_start:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="scheduled_end must be after scheduled_start.",
        )

    new_venue = updates.get("venue_id", current.get("venue_id"))
    new_status = updates.get("status", current.get("status"))
    if new_status not in ("cancelled", "postponed"):
        existing = db.table("matches").select("*").execute().data or []
        mp_map = get_match_participants_map(db, [str(m["id"]) for m in existing])
        team_ids = [str(t) for t in (current.get("team_a_id"), current.get("team_b_id")) if t]
        cur_parts = mp_map.get(str(match_id), [])
        team_ids.extend(str(p["team_id"]) for p in cur_parts if p.get("team_id"))
        ath_ids = [str(p["athlete_id"]) for p in cur_parts if p.get("athlete_id")]

        conflicts = check_schedule_conflicts(
            existing_matches=existing,
            venue_id=str(new_venue) if new_venue else None,
            scheduled_start=new_start,
            scheduled_end=new_end,
            team_ids=team_ids,
            athlete_ids=ath_ids,
            exclude_match_id=str(match_id),
            participants_by_match=mp_map,
        )
        if conflicts:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"message": "Updated schedule conflicts with an existing booking.", "conflicts": conflicts},
            )

    if not updates:
        return current
    res = db.table("matches").update(updates).eq("id", str(match_id)).execute()
    return res.data[0] if res.data else current


@router.delete("/api/matches/{match_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_match(
    match_id: UUID,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    fetch_one(db, "matches", str(match_id), "Match")
    db.table("matches").delete().eq("id", str(match_id)).execute()


@router.post("/api/matches/generate/round-robin", status_code=status.HTTP_201_CREATED)
def generate_round_robin_endpoint(
    body: RoundRobinGenerateRequest,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    sport = fetch_one(db, "sports", str(body.sport_id), "Sport")
    for tid in body.team_ids:
        ensure_team_roster_ready(db, str(tid), sport)

    existing = db.table("matches").select("*").execute().data or []
    generated = generate_round_robin_matches(
        tournament_id=str(body.tournament_id),
        sport_id=str(body.sport_id),
        division=body.division,
        team_ids=[str(t) for t in body.team_ids],
        venue_ids=[str(v) for v in body.venue_ids],
        start_time=body.start_time,
        match_duration_minutes=body.match_duration_minutes,
        buffer_minutes=body.buffer_minutes,
        double_round_robin=body.double_round_robin,
        existing_matches=existing,
    )
    inserted = db.table("matches").insert(generated).execute().data or []
    return {"created_count": len(inserted), "matches": inserted}


@router.post("/api/matches/generate/single-elimination", status_code=status.HTTP_201_CREATED)
def generate_single_elimination_endpoint(
    body: EliminationGenerateRequest,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    sport = fetch_one(db, "sports", str(body.sport_id), "Sport")
    for tid in body.team_ids:
        ensure_team_roster_ready(db, str(tid), sport)

    existing = db.table("matches").select("*").execute().data or []
    generated = generate_single_elimination_matches(
        tournament_id=str(body.tournament_id),
        sport_id=str(body.sport_id),
        division=body.division,
        team_ids=[str(t) for t in body.team_ids],
        venue_ids=[str(v) for v in body.venue_ids],
        start_time=body.start_time,
        match_duration_minutes=body.match_duration_minutes,
        buffer_minutes=body.buffer_minutes,
        existing_matches=existing,
    )
    # Insert from final round backwards so next_match_id FK targets already exist!
    ordered_for_fk = sorted(generated, key=lambda r: -int(r["round_number"]))
    inserted = db.table("matches").insert(ordered_for_fk).execute().data or []
    inserted.sort(key=lambda r: (int(r["round_number"]), int(r["match_number"])))
    return {"created_count": len(inserted), "matches": inserted}


@router.post("/api/matches/generate/heats", status_code=status.HTTP_201_CREATED)
def generate_heats_endpoint(
    body: HeatGenerateRequest,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    fetch_one(db, "sports", str(body.sport_id), "Sport")
    fetch_one(db, "venues", str(body.venue_id), "Venue")

    existing = db.table("matches").select("*").execute().data or []
    mp_map = get_match_participants_map(db, [str(m["id"]) for m in existing])
    matches_out, participants_out = generate_heat_matches(
        tournament_id=str(body.tournament_id),
        sport_id=str(body.sport_id),
        division=body.division,
        venue_id=str(body.venue_id),
        start_time=body.start_time,
        heat_duration_minutes=body.heat_duration_minutes,
        buffer_minutes=body.buffer_minutes,
        lanes_per_heat=body.lanes_per_heat,
        athlete_ids=[str(a) for a in body.athlete_ids],
        team_ids=[str(t) for t in body.team_ids],
        existing_matches=existing,
        existing_participants_by_match=mp_map,
    )
    inserted_matches = db.table("matches").insert(matches_out).execute().data or []
    inserted_parts = db.table("match_participants").insert(participants_out).execute().data or []
    return {
        "created_heats": len(inserted_matches),
        "matches": inserted_matches,
        "participants": inserted_parts,
    }
