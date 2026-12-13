"""Teams and Roster management router."""

from __future__ import annotations

import re
import sys
from pathlib import Path
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status

if __package__ and "." in __package__:
    from ..dependencies import (
        AuthUser,
        ensure_team_roster_ready,
        execute_with_optional_columns,
        fetch_one,
        get_current_user,
        get_db,
        log_activity,
        require_roles,
        sync_team_status_from_roster,
    )
    from ..models import RosterAddRequest, RosterUpdateRequest, TeamCreate, TeamUpdate
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent.parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from dependencies import (
        AuthUser,
        ensure_team_roster_ready,
        execute_with_optional_columns,
        fetch_one,
        get_current_user,
        get_db,
        log_activity,
        require_roles,
        sync_team_status_from_roster,
    )
    from models import RosterAddRequest, RosterUpdateRequest, TeamCreate, TeamUpdate

router = APIRouter(tags=["teams"])


@router.get("/api/teams")
def list_teams(
    tournament_id: Optional[UUID] = Query(None),
    sport_id: Optional[UUID] = Query(None),
    division: Optional[str] = Query(None),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    query = db.table("teams").select("*").order("name")
    if tournament_id:
        query = query.eq("tournament_id", str(tournament_id))
    if sport_id:
        query = query.eq("sport_id", str(sport_id))
    if division:
        query = query.eq("division", division)
    teams = query.execute().data or []

    counts: dict[str, int] = {}
    try:
        rosters = db.table("team_rosters").select("team_id,is_active").eq("is_active", True).execute().data or []
        for r in rosters:
            tid = str(r["team_id"])
            counts[tid] = counts.get(tid, 0) + 1
    except Exception:
        counts = {}

    for t in teams:
        t["roster_count"] = counts.get(str(t["id"]), 0)
    return teams


@router.post("/api/teams", status_code=status.HTTP_201_CREATED)
def create_team(
    body: TeamCreate,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    sport = fetch_one(db, "sports", str(body.sport_id), "Sport")
    fetch_one(db, "tournaments", str(body.tournament_id), "Tournament")

    min_p = int(sport["min_players"])
    max_p = int(sport["max_players"])
    unique_athletes = list(dict.fromkeys(str(a) for a in body.athlete_ids))

    if len(unique_athletes) > max_p:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Initial roster ({len(unique_athletes)}) exceeds maximum {max_p} players for {sport['name']}.",
        )

    dup_team = (
        db.table("teams")
        .select("id,name")
        .eq("tournament_id", str(body.tournament_id))
        .eq("sport_id", str(body.sport_id))
        .eq("division", body.division)
        .eq("status", "active")
        .execute()
    )
    if any(t["name"].strip().lower() == body.name.strip().lower() for t in (dup_team.data or [])):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"An active team named '{body.name}' already exists in {sport['name']} ({body.division}).",
        )

    athletes_map: dict[str, dict[str, Any]] = {}
    if unique_athletes:
        ath_res = db.table("athletes").select("*").in_("id", unique_athletes).execute()
        athletes_map = {str(a["id"]): a for a in (ath_res.data or [])}
        if len(athletes_map) != len(unique_athletes):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="One or more selected athletes do not exist.")
        seen_jerseys: dict[int, str] = {}
        for aid in unique_athletes:
            ath = athletes_map[aid]
            if not ath.get("is_eligible"):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Athlete '{ath['full_name']}' is marked ineligible.",
                )
            jnum = ath.get("jersey_number")
            if jnum is not None:
                if jnum in seen_jerseys:
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail=f"Duplicate jersey #{jnum} for '{ath['full_name']}' and '{seen_jerseys[jnum]}' on the same team.",
                    )
                seen_jerseys[jnum] = ath["full_name"]

        existing_reg = (
            db.table("team_rosters")
            .select("athlete_id,team_id")
            .eq("tournament_id", str(body.tournament_id))
            .eq("sport_id", str(body.sport_id))
            .eq("is_active", True)
            .in_("athlete_id", unique_athletes)
            .execute()
        )
        if existing_reg.data:
            conflict_aid = str(existing_reg.data[0]["athlete_id"])
            conflict_name = athletes_map[conflict_aid]["full_name"]
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Athlete '{conflict_name}' is already actively registered on another team in this tournament & sport.",
            )

    initial_status = body.status
    if unique_athletes and initial_status == "active" and len(unique_athletes) < min_p:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Active team requires at least {min_p} players for {sport['name']} (got {len(unique_athletes)}).",
        )
    if not unique_athletes and initial_status == "active" and min_p > 1:
        initial_status = "pending"

    team_payload = {
        "tournament_id": str(body.tournament_id),
        "sport_id": str(body.sport_id),
        "name": body.name.strip(),
        "short_code": (body.short_code or re.sub(r"[^A-Za-z0-9]", "", body.name)[:4]).upper(),
        "division": body.division,
        "color_hex": body.color_hex or "#113b67",
        "manager_name": body.manager_name.strip() if body.manager_name else None,
        "captain_player_id": str(body.captain_player_id) if body.captain_player_id else None,
        "logo_url": body.logo_url,
        "status": initial_status,
    }
    created_team = execute_with_optional_columns(
        lambda p: db.table("teams").insert(p).execute(),
        team_payload,
        {"manager_name", "captain_player_id", "color_hex"},
    ).data[0]

    if unique_athletes:
        roster_rows = [
            {
                "team_id": created_team["id"],
                "athlete_id": aid,
                "tournament_id": str(body.tournament_id),
                "sport_id": str(body.sport_id),
                "jersey_number": athletes_map[aid].get("jersey_number"),
                "role_in_team": athletes_map[aid].get("position") or "Player",
                "is_active": True,
            }
            for aid in unique_athletes
        ]
        db.table("team_rosters").insert(roster_rows).execute()

    created_team["roster_count"] = len(unique_athletes)
    created_team["roster_ready"] = len(unique_athletes) >= min_p
    log_activity(db, user, "TEAM_CREATED", "team", str(created_team["id"]), f"Created team {created_team['name']}")
    return created_team


@router.patch("/api/teams/{team_id}")
def update_team(
    team_id: UUID,
    body: TeamUpdate,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    team = fetch_one(db, "teams", str(team_id), "Team")

    updates = body.model_dump(exclude_unset=True, mode="json")
    if "name" in updates and updates["name"] is not None:
        updates["name"] = updates["name"].strip()
    new_name = (updates.get("name") or team["name"]).strip()
    new_div = updates.get("division", team["division"])
    new_status = updates.get("status", team["status"])
    if new_status == "active":
        same_scope = (
            db.table("teams")
            .select("id,name")
            .eq("tournament_id", str(team["tournament_id"]))
            .eq("sport_id", str(team["sport_id"]))
            .eq("division", new_div)
            .eq("status", "active")
            .execute()
            .data
            or []
        )
        if any(
            str(t["id"]) != str(team_id)
            and str(t.get("name") or "").strip().lower() == new_name.lower()
            for t in same_scope
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"An active team named '{new_name}' already exists in {new_div}.",
            )
    if updates.get("status") == "active":
        sport = fetch_one(db, "sports", str(team["sport_id"]), "Sport")
        ensure_team_roster_ready(db, str(team_id), sport)
    if not updates:
        return team
    res = execute_with_optional_columns(
        lambda p: db.table("teams").update(p).eq("id", str(team_id)).execute(),
        updates,
        {"manager_name", "captain_player_id", "color_hex"},
    )
    updated = res.data[0] if res.data else team
    log_activity(db, user, "TEAM_UPDATED", "team", str(team_id), f"Updated team {updated['name']}")
    return updated


@router.delete("/api/teams/{team_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_team(
    team_id: UUID,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    team = fetch_one(db, "teams", str(team_id), "Team")
    db.table("teams").delete().eq("id", str(team_id)).execute()
    log_activity(db, user, "TEAM_DELETED", "team", str(team_id), f"Deleted team {team['name']}")


@router.get("/api/teams/{team_id}/roster")
def get_team_roster(
    team_id: UUID,
    _user: AuthUser = Depends(get_current_user),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    team = fetch_one(db, "teams", str(team_id), "Team")
    sport = fetch_one(db, "sports", str(team["sport_id"]), "Sport")
    rosters = (
        db.table("team_rosters")
        .select("*")
        .eq("team_id", str(team_id))
        .eq("is_active", True)
        .execute()
        .data
        or []
    )
    athlete_ids = [r["athlete_id"] for r in rosters]
    athletes_by_id: dict[str, dict[str, Any]] = {}
    if athlete_ids:
        ath_res = db.table("athletes").select("*").in_("id", athlete_ids).execute().data or []
        athletes_by_id = {str(a["id"]): a for a in ath_res}

    members = [{**r, "athlete": athletes_by_id.get(str(r["athlete_id"]), {})} for r in rosters]

    return {
        "team": team,
        "sport": sport,
        "min_players": sport["min_players"],
        "max_players": sport["max_players"],
        "roster_count": len(members),
        "roster_ready": len(members) >= int(sport["min_players"]),
        "members": members,
    }


@router.post("/api/teams/{team_id}/roster", status_code=status.HTTP_201_CREATED)
def add_athlete_to_roster(
    team_id: UUID,
    body: RosterAddRequest,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    team = fetch_one(db, "teams", str(team_id), "Team")

    sport = fetch_one(db, "sports", str(team["sport_id"]), "Sport")
    athlete = fetch_one(db, "athletes", str(body.athlete_id), "Athlete")

    if not athlete.get("is_eligible"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Athlete '{athlete['full_name']}' is marked ineligible.",
        )

    current_roster = (
        db.table("team_rosters")
        .select("id,athlete_id,jersey_number")
        .eq("team_id", str(team_id))
        .eq("is_active", True)
        .execute()
        .data
        or []
    )
    if len(current_roster) >= int(sport["max_players"]):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Roster full: maximum {sport['max_players']} players allowed for {sport['name']}.",
        )

    effective_jersey = body.jersey_number if body.jersey_number is not None else athlete.get("jersey_number")
    if effective_jersey is not None:
        if any(r.get("jersey_number") == effective_jersey for r in current_roster):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Jersey #{effective_jersey} is already assigned on team '{team['name']}'.",
            )

    dup_reg = (
        db.table("team_rosters")
        .select("id,team_id")
        .eq("tournament_id", str(team["tournament_id"]))
        .eq("sport_id", str(team["sport_id"]))
        .eq("athlete_id", str(body.athlete_id))
        .eq("is_active", True)
        .execute()
        .data
        or []
    )
    if dup_reg:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Athlete '{athlete['full_name']}' already has an active registration in this tournament and sport.",
        )

    row = {
        "team_id": str(team_id),
        "athlete_id": str(body.athlete_id),
        "tournament_id": str(team["tournament_id"]),
        "sport_id": str(team["sport_id"]),
        "jersey_number": effective_jersey,
        "role_in_team": body.role_in_team,
        "is_active": True,
    }
    inserted = db.table("team_rosters").insert(row).execute().data[0]
    updated_team = sync_team_status_from_roster(db, str(team_id), sport)
    jersey_note = f" (#{effective_jersey})" if effective_jersey is not None else ""
    log_activity(db, user, "ROSTER_MEMBER_ADDED", "team", str(team_id), f"Added {athlete['full_name']}{jersey_note} to {team['name']}")
    return {"member": inserted, "team": updated_team}


@router.patch("/api/teams/{team_id}/roster/{athlete_id}")
def update_roster_member(
    team_id: UUID,
    athlete_id: UUID,
    body: RosterUpdateRequest,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    team = fetch_one(db, "teams", str(team_id), "Team")
    current_roster = (
        db.table("team_rosters")
        .select("id,athlete_id,jersey_number,role_in_team")
        .eq("team_id", str(team_id))
        .eq("is_active", True)
        .execute()
        .data
        or []
    )
    member = next((r for r in current_roster if str(r["athlete_id"]) == str(athlete_id)), None)
    if not member:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Player is not on this team's active roster.")

    updates = body.model_dump(exclude_unset=True, mode="json")
    if "jersey_number" in updates and updates["jersey_number"] is not None:
        if any(
            str(r["athlete_id"]) != str(athlete_id) and r.get("jersey_number") == updates["jersey_number"]
            for r in current_roster
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Jersey #{updates['jersey_number']} is already assigned on team '{team['name']}'.",
            )
    if not updates:
        return {"member": member, "team": team}
    res = (
        db.table("team_rosters")
        .update(updates)
        .eq("team_id", str(team_id))
        .eq("athlete_id", str(athlete_id))
        .execute()
    )
    updated = res.data[0] if res.data else {**member, **updates}
    log_activity(db, user, "ROSTER_MEMBER_UPDATED", "team", str(team_id), f"Updated roster entry on {team['name']}")
    return {"member": updated, "team": team}


@router.delete("/api/teams/{team_id}/roster/{athlete_id}")
def remove_athlete_from_roster(
    team_id: UUID,
    athlete_id: UUID,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    team = fetch_one(db, "teams", str(team_id), "Team")

    sport = fetch_one(db, "sports", str(team["sport_id"]), "Sport")
    db.table("team_rosters").delete().eq("team_id", str(team_id)).eq("athlete_id", str(athlete_id)).execute()
    updated_team = sync_team_status_from_roster(db, str(team_id), sport)
    log_activity(db, user, "ROSTER_MEMBER_REMOVED", "team", str(team_id), f"Removed athlete {athlete_id} from {team['name']}")
    return {"removed": True, "team": updated_team}
