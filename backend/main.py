"""FastAPI backend application for the Sports Management System."""

from __future__ import annotations

import csv
import io
import re
import sys
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Optional
from uuid import UUID

from fastapi import Depends, FastAPI, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

if __package__:
    from .database import (
        DatabaseNotConfiguredError,
        get_cors_origins,
        get_scoped_client,
        get_storage_bucket,
        get_supabase_auth_client,
        get_supabase_client,
        is_supabase_configured,
    )
    from .models import (
        AnnouncementCreate,
        AthleteCreate,
        AthleteUpdate,
        ConflictCheckRequest,
        EliminationGenerateRequest,
        EquipmentActionRequest,
        EquipmentCreate,
        HeatGenerateRequest,
        MatchCreate,
        MatchUpdate,
        RosterAddRequest,
        RoundRobinGenerateRequest,
        ScoreSubmissionRequest,
        SportCreate,
        SportUpdate,
        TeamCreate,
        TeamUpdate,
        TournamentCreate,
        VenueCreate,
        VenueUpdate,
    )
    from .services.scheduler import (
        check_schedule_conflicts,
        generate_heat_matches,
        generate_round_robin_matches,
        generate_single_elimination_matches,
        parse_iso_datetime,
    )
    from .services.scoring_engine import (
        ScoreValidationError,
        calculate_standings,
        evaluate_match_score,
    )
else:
    _BACKEND_DIR = str(Path(__file__).resolve().parent)
    if _BACKEND_DIR not in sys.path:
        sys.path.insert(0, _BACKEND_DIR)
    from database import (
        DatabaseNotConfiguredError,
        get_cors_origins,
        get_scoped_client,
        get_storage_bucket,
        get_supabase_auth_client,
        get_supabase_client,
        is_supabase_configured,
    )
    from models import (
        AnnouncementCreate,
        AthleteCreate,
        AthleteUpdate,
        ConflictCheckRequest,
        EliminationGenerateRequest,
        EquipmentActionRequest,
        EquipmentCreate,
        HeatGenerateRequest,
        MatchCreate,
        MatchUpdate,
        RosterAddRequest,
        RoundRobinGenerateRequest,
        ScoreSubmissionRequest,
        SportCreate,
        SportUpdate,
        TeamCreate,
        TeamUpdate,
        TournamentCreate,
        VenueCreate,
        VenueUpdate,
    )
    from services.scheduler import (
        check_schedule_conflicts,
        generate_heat_matches,
        generate_round_robin_matches,
        generate_single_elimination_matches,
        parse_iso_datetime,
    )
    from services.scoring_engine import (
        ScoreValidationError,
        calculate_standings,
        evaluate_match_score,
    )


app = FastAPI(
    title="Sports Management System API",
    description="Dynamic multi-sport tournament, scheduling, live scoring, standings, and inventory backend.",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

security = HTTPBearer(auto_error=False)


@dataclass
class AuthUser:
    id: str
    email: str
    role: str
    full_name: str
    access_token: Optional[str] = None


def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.strip().lower()).strip("-")
    return slug or "sport"


def get_db(credentials: Optional[HTTPAuthorizationCredentials] = Depends(security)) -> Any:
    try:
        token = credentials.credentials if credentials else None
        return get_scoped_client(token)
    except DatabaseNotConfiguredError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc


def get_optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
) -> Optional[AuthUser]:
    if not credentials or not credentials.credentials:
        return None
    token = credentials.credentials
    try:
        auth_client = get_supabase_auth_client()
        user_resp = auth_client.auth.get_user(token)
    except DatabaseNotConfiguredError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired access token.") from exc

    sb_user = getattr(user_resp, "user", None)
    if sb_user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired access token.")

    db = get_scoped_client(token)
    prof_res = db.table("profiles").select("id,email,full_name,role").eq("id", str(sb_user.id)).limit(1).execute()
    if prof_res.data:
        prof = prof_res.data[0]
        return AuthUser(
            id=str(prof["id"]),
            email=prof.get("email") or getattr(sb_user, "email", "") or "",
            role=prof.get("role", "athlete"),
            full_name=prof.get("full_name", "User"),
            access_token=token,
        )

    meta = getattr(sb_user, "user_metadata", None) or {}
    return AuthUser(
        id=str(sb_user.id),
        email=getattr(sb_user, "email", "") or "",
        role=meta.get("role", "athlete"),
        full_name=meta.get("full_name", "User"),
        access_token=token,
    )


def get_current_user(user: Optional[AuthUser] = Depends(get_optional_user)) -> AuthUser:
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")
    return user


def require_roles(*allowed_roles: str) -> Callable[[AuthUser], AuthUser]:
    def _checker(user: AuthUser = Depends(get_current_user)) -> AuthUser:
        if user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role '{user.role}' is not permitted for this action. Allowed: {', '.join(allowed_roles)}.",
            )
        return user

    return _checker


def _fetch_one(db: Any, table: str, row_id: str, label: str) -> dict[str, Any]:
    res = db.table(table).select("*").eq("id", row_id).limit(1).execute()
    if not res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"{label} not found.")
    return res.data[0]


def _get_match_participants_map(db: Any, match_ids: list[str]) -> dict[str, list[dict[str, Any]]]:
    if not match_ids:
        return {}
    res = db.table("match_participants").select("*").in_("match_id", match_ids).execute()
    grouped: dict[str, list[dict[str, Any]]] = {}
    for row in res.data or []:
        grouped.setdefault(str(row["match_id"]), []).append(row)
    return grouped


def _ensure_team_roster_ready(db: Any, team_id: str, sport: dict[str, Any]) -> None:
    team = _fetch_one(db, "teams", team_id, "Team")
    roster_res = (
        db.table("team_rosters")
        .select("id")
        .eq("team_id", team_id)
        .eq("is_active", True)
        .execute()
    )
    count = len(roster_res.data or [])
    min_players = int(sport.get("min_players", 1))
    max_players = int(sport.get("max_players", 1))
    if count < min_players:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Team '{team['name']}' has {count}/{min_players} minimum required active players for {sport['name']}.",
        )
    if count > max_players:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Team '{team['name']}' exceeds maximum roster size ({count}/{max_players}) for {sport['name']}.",
        )


def _sync_team_status_from_roster(db: Any, team_id: str, sport: dict[str, Any]) -> dict[str, Any]:
    team = _fetch_one(db, "teams", team_id, "Team")
    roster_res = (
        db.table("team_rosters")
        .select("id")
        .eq("team_id", team_id)
        .eq("is_active", True)
        .execute()
    )
    count = len(roster_res.data or [])
    min_players = int(sport.get("min_players", 1))
    new_status = team["status"]
    if team["status"] == "pending" and count >= min_players:
        new_status = "active"
    elif team["status"] == "active" and count < min_players:
        new_status = "pending"

    if new_status != team["status"]:
        updated = db.table("teams").update({"status": new_status}).eq("id", team_id).execute()
        if updated.data:
            team = updated.data[0]
    team["roster_count"] = count
    team["roster_ready"] = count >= min_players
    return team


# ----------------------------------------------------------------------------
# Health & Current User
# ----------------------------------------------------------------------------
@app.get("/api/health")
def health_check() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "sports-management-api",
        "supabase_configured": is_supabase_configured(),
        "storage_bucket": get_storage_bucket(),
    }


@app.get("/api/me")
def read_current_user(user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    return {
        "id": user.id,
        "email": user.email,
        "role": user.role,
        "full_name": user.full_name,
    }


@app.get("/api/profiles")
def list_profiles(
    role: Optional[str] = Query(None),
    _user: AuthUser = Depends(get_current_user),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    query = db.table("profiles").select("id,email,full_name,role,avatar_url").order("full_name")
    if role:
        query = query.eq("role", role)
    return query.execute().data or []


# ----------------------------------------------------------------------------
# Sports Catalog (Dynamic Sport Rules Engine)
# ----------------------------------------------------------------------------
@app.get("/api/sports")
def list_sports(
    category: Optional[str] = Query(None),
    active_only: bool = Query(True),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    query = db.table("sports").select("*").order("category").order("name")
    if category:
        query = query.eq("category", category)
    if active_only:
        query = query.eq("is_active", True)
    res = query.execute()
    return res.data or []


@app.post("/api/sports", status_code=status.HTTP_201_CREATED)
def create_sport(
    body: SportCreate,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    slug = _slugify(body.slug or body.name)
    existing = db.table("sports").select("id").eq("slug", slug).limit(1).execute()
    if existing.data:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Sport '{body.name}' already exists.")

    payload = {
        "name": body.name.strip(),
        "slug": slug,
        "category": body.category.value,
        "participant_type": body.participant_type.value,
        "scoring_type": body.scoring_type.value,
        "min_players": body.min_players,
        "max_players": body.max_players,
        "divisions": body.divisions,
        "rules_config": body.rules_config,
        "is_active": body.is_active,
        "created_by": user.id,
    }
    res = db.table("sports").insert(payload).execute()
    return res.data[0]


@app.patch("/api/sports/{sport_id}")
def update_sport(
    sport_id: UUID,
    body: SportUpdate,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    current = _fetch_one(db, "sports", str(sport_id), "Sport")
    updates = body.model_dump(exclude_none=True, mode="json")
    min_p = updates.get("min_players", current["min_players"])
    max_p = updates.get("max_players", current["max_players"])
    if max_p < min_p:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="max_players cannot be less than min_players.")
    if not updates:
        return current
    res = db.table("sports").update(updates).eq("id", str(sport_id)).execute()
    return res.data[0] if res.data else current


# ----------------------------------------------------------------------------
# Tournaments
# ----------------------------------------------------------------------------
@app.get("/api/tournaments")
def list_tournaments(db: Any = Depends(get_db)) -> list[dict[str, Any]]:
    res = db.table("tournaments").select("*").order("start_date", desc=True).execute()
    return res.data or []


@app.post("/api/tournaments", status_code=status.HTTP_201_CREATED)
def create_tournament(
    body: TournamentCreate,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    res = db.table("tournaments").insert(body.model_dump(mode="json")).execute()
    return res.data[0]


# ----------------------------------------------------------------------------
# Athletes
# ----------------------------------------------------------------------------
@app.get("/api/athletes")
def list_athletes(
    sport_id: Optional[UUID] = Query(None),
    eligible_only: bool = Query(False),
    _user: AuthUser = Depends(get_current_user),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    query = db.table("athletes").select("*").order("full_name")
    if sport_id:
        query = query.eq("primary_sport_id", str(sport_id))
    if eligible_only:
        query = query.eq("is_eligible", True).eq("medical_clearance", True)
    res = query.execute()
    return res.data or []


@app.post("/api/athletes", status_code=status.HTTP_201_CREATED)
def create_athlete(
    body: AthleteCreate,
    _user: AuthUser = Depends(require_roles("admin", "coach")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    res = db.table("athletes").insert(body.model_dump(mode="json")).execute()
    return res.data[0]


@app.patch("/api/athletes/{athlete_id}")
def update_athlete(
    athlete_id: UUID,
    body: AthleteUpdate,
    _user: AuthUser = Depends(require_roles("admin", "coach")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    current = _fetch_one(db, "athletes", str(athlete_id), "Athlete")
    updates = body.model_dump(exclude_unset=True, mode="json")
    if not updates:
        return current
    res = db.table("athletes").update(updates).eq("id", str(athlete_id)).execute()
    return res.data[0] if res.data else current


@app.delete("/api/athletes/{athlete_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_athlete(
    athlete_id: UUID,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    _fetch_one(db, "athletes", str(athlete_id), "Athlete")
    db.table("athletes").delete().eq("id", str(athlete_id)).execute()


# ----------------------------------------------------------------------------
# Teams & Roster Rules Enforcement
# ----------------------------------------------------------------------------
@app.get("/api/teams")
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


@app.post("/api/teams", status_code=status.HTTP_201_CREATED)
def create_team(
    body: TeamCreate,
    user: AuthUser = Depends(require_roles("admin", "coach")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    sport = _fetch_one(db, "sports", str(body.sport_id), "Sport")
    _fetch_one(db, "tournaments", str(body.tournament_id), "Tournament")

    min_p = int(sport["min_players"])
    max_p = int(sport["max_players"])
    unique_athletes = list(dict.fromkeys(str(a) for a in body.athlete_ids))

    if len(unique_athletes) > max_p:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Initial roster ({len(unique_athletes)}) exceeds maximum {max_p} players for {sport['name']}.",
        )

    # Check duplicate active team name in tournament/sport/division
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

    # Validate initial athletes (eligibility + no duplicate active registration in same tournament & sport)
    athletes_map: dict[str, dict[str, Any]] = {}
    if unique_athletes:
        ath_res = db.table("athletes").select("*").in_("id", unique_athletes).execute()
        athletes_map = {str(a["id"]): a for a in (ath_res.data or [])}
        if len(athletes_map) != len(unique_athletes):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="One or more selected athletes do not exist.")
        for aid in unique_athletes:
            ath = athletes_map[aid]
            if not ath.get("is_eligible"):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Athlete '{ath['full_name']}' is marked ineligible.",
                )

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

    coach_id = str(body.coach_id) if body.coach_id else (user.id if user.role == "coach" else None)
    team_payload = {
        "tournament_id": str(body.tournament_id),
        "sport_id": str(body.sport_id),
        "name": body.name.strip(),
        "short_code": (body.short_code or re.sub(r"[^A-Za-z0-9]", "", body.name)[:4]).upper(),
        "division": body.division,
        "coach_id": coach_id,
        "logo_url": body.logo_url,
        "status": initial_status,
    }
    created_team = db.table("teams").insert(team_payload).execute().data[0]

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
    return created_team


@app.patch("/api/teams/{team_id}")
def update_team(
    team_id: UUID,
    body: TeamUpdate,
    user: AuthUser = Depends(require_roles("admin", "coach")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    team = _fetch_one(db, "teams", str(team_id), "Team")
    if user.role == "coach" and str(team.get("coach_id") or "") != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Coaches can only update their own teams.")

    updates = body.model_dump(exclude_unset=True, mode="json")
    if updates.get("status") == "active":
        sport = _fetch_one(db, "sports", str(team["sport_id"]), "Sport")
        _ensure_team_roster_ready(db, str(team_id), sport)
    if not updates:
        return team
    res = db.table("teams").update(updates).eq("id", str(team_id)).execute()
    return res.data[0] if res.data else team


@app.delete("/api/teams/{team_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_team(
    team_id: UUID,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    _fetch_one(db, "teams", str(team_id), "Team")
    db.table("teams").delete().eq("id", str(team_id)).execute()


@app.get("/api/teams/{team_id}/roster")
def get_team_roster(
    team_id: UUID,
    _user: AuthUser = Depends(get_current_user),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    team = _fetch_one(db, "teams", str(team_id), "Team")
    sport = _fetch_one(db, "sports", str(team["sport_id"]), "Sport")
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

    members = []
    for r in rosters:
        ath = athletes_by_id.get(str(r["athlete_id"]), {})
        members.append({**r, "athlete": ath})

    return {
        "team": team,
        "sport": sport,
        "min_players": sport["min_players"],
        "max_players": sport["max_players"],
        "roster_count": len(members),
        "roster_ready": len(members) >= int(sport["min_players"]),
        "members": members,
    }


@app.post("/api/teams/{team_id}/roster", status_code=status.HTTP_201_CREATED)
def add_athlete_to_roster(
    team_id: UUID,
    body: RosterAddRequest,
    user: AuthUser = Depends(require_roles("admin", "coach")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    team = _fetch_one(db, "teams", str(team_id), "Team")
    if user.role == "coach" and str(team.get("coach_id") or "") != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Coaches can only edit rosters for their own teams.")

    sport = _fetch_one(db, "sports", str(team["sport_id"]), "Sport")
    athlete = _fetch_one(db, "athletes", str(body.athlete_id), "Athlete")

    if not athlete.get("is_eligible"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Athlete '{athlete['full_name']}' is marked ineligible.",
        )

    current_roster = (
        db.table("team_rosters")
        .select("id,athlete_id")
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

    # Prevent duplicate active registrations in the same tournament & sport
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
        "jersey_number": body.jersey_number if body.jersey_number is not None else athlete.get("jersey_number"),
        "role_in_team": body.role_in_team,
        "is_active": True,
    }
    inserted = db.table("team_rosters").insert(row).execute().data[0]
    updated_team = _sync_team_status_from_roster(db, str(team_id), sport)
    return {"member": inserted, "team": updated_team}


@app.delete("/api/teams/{team_id}/roster/{athlete_id}")
def remove_athlete_from_roster(
    team_id: UUID,
    athlete_id: UUID,
    user: AuthUser = Depends(require_roles("admin", "coach")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    team = _fetch_one(db, "teams", str(team_id), "Team")
    if user.role == "coach" and str(team.get("coach_id") or "") != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Coaches can only edit rosters for their own teams.")

    sport = _fetch_one(db, "sports", str(team["sport_id"]), "Sport")
    db.table("team_rosters").delete().eq("team_id", str(team_id)).eq("athlete_id", str(athlete_id)).execute()
    updated_team = _sync_team_status_from_roster(db, str(team_id), sport)
    return {"removed": True, "team": updated_team}


# ----------------------------------------------------------------------------
# Venues
# ----------------------------------------------------------------------------
@app.get("/api/venues")
def list_venues(db: Any = Depends(get_db)) -> list[dict[str, Any]]:
    res = db.table("venues").select("*").order("name").execute()
    return res.data or []


@app.post("/api/venues", status_code=status.HTTP_201_CREATED)
def create_venue(
    body: VenueCreate,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    res = db.table("venues").insert(body.model_dump(mode="json")).execute()
    return res.data[0]


@app.patch("/api/venues/{venue_id}")
def update_venue(
    venue_id: UUID,
    body: VenueUpdate,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    current = _fetch_one(db, "venues", str(venue_id), "Venue")
    updates = body.model_dump(exclude_unset=True, mode="json")
    if not updates:
        return current
    res = db.table("venues").update(updates).eq("id", str(venue_id)).execute()
    return res.data[0] if res.data else current


@app.delete("/api/venues/{venue_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_venue(
    venue_id: UUID,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    _fetch_one(db, "venues", str(venue_id), "Venue")
    db.table("venues").delete().eq("id", str(venue_id)).execute()


# ----------------------------------------------------------------------------
# Matches, Conflict Checking & Bracket / Round-Robin / Heat Generation
# ----------------------------------------------------------------------------
@app.get("/api/matches")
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
    mp_map = _get_match_participants_map(db, match_ids)
    for m in matches:
        m["participants"] = mp_map.get(str(m["id"]), [])
    return matches


@app.post("/api/matches/check-conflicts")
def preflight_conflict_check(
    body: ConflictCheckRequest,
    _user: AuthUser = Depends(require_roles("admin", "coach", "scorekeeper")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    existing = db.table("matches").select("*").execute().data or []
    mp_map = _get_match_participants_map(db, [str(m["id"]) for m in existing])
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


@app.post("/api/matches", status_code=status.HTTP_201_CREATED)
def create_match(
    body: MatchCreate,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    sport = _fetch_one(db, "sports", str(body.sport_id), "Sport")
    if body.venue_id:
        venue = _fetch_one(db, "venues", str(body.venue_id), "Venue")
        if venue.get("status") == "maintenance":
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Venue '{venue['name']}' is under maintenance.")

    team_ids = [str(t) for t in (body.team_a_id, body.team_b_id) if t]
    for tid in team_ids:
        _ensure_team_roster_ready(db, tid, sport)

    p_teams = [str(p.team_id) for p in body.participants if p.team_id]
    p_athletes = [str(p.athlete_id) for p in body.participants if p.athlete_id]
    all_team_ids = list(dict.fromkeys(team_ids + p_teams))

    existing = db.table("matches").select("*").execute().data or []
    mp_map = _get_match_participants_map(db, [str(m["id"]) for m in existing])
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


@app.patch("/api/matches/{match_id}")
def update_match(
    match_id: UUID,
    body: MatchUpdate,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    current = _fetch_one(db, "matches", str(match_id), "Match")
    updates = body.model_dump(exclude_unset=True, mode="json")

    new_start = parse_iso_datetime(updates.get("scheduled_start", current["scheduled_start"]))
    new_end = parse_iso_datetime(updates.get("scheduled_end", current["scheduled_end"]))
    if new_end <= new_start:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="scheduled_end must be after scheduled_start.")

    new_venue = updates.get("venue_id", current.get("venue_id"))
    new_status = updates.get("status", current.get("status"))
    if new_status not in ("cancelled", "postponed"):
        existing = db.table("matches").select("*").execute().data or []
        mp_map = _get_match_participants_map(db, [str(m["id"]) for m in existing])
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


@app.delete("/api/matches/{match_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_match(
    match_id: UUID,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    _fetch_one(db, "matches", str(match_id), "Match")
    db.table("matches").delete().eq("id", str(match_id)).execute()


@app.post("/api/matches/generate/round-robin", status_code=status.HTTP_201_CREATED)
def generate_round_robin_endpoint(
    body: RoundRobinGenerateRequest,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    sport = _fetch_one(db, "sports", str(body.sport_id), "Sport")
    for tid in body.team_ids:
        _ensure_team_roster_ready(db, str(tid), sport)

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


@app.post("/api/matches/generate/single-elimination", status_code=status.HTTP_201_CREATED)
def generate_single_elimination_endpoint(
    body: EliminationGenerateRequest,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    sport = _fetch_one(db, "sports", str(body.sport_id), "Sport")
    for tid in body.team_ids:
        _ensure_team_roster_ready(db, str(tid), sport)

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


@app.post("/api/matches/generate/heats", status_code=status.HTTP_201_CREATED)
def generate_heats_endpoint(
    body: HeatGenerateRequest,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    _fetch_one(db, "sports", str(body.sport_id), "Sport")
    _fetch_one(db, "venues", str(body.venue_id), "Venue")

    existing = db.table("matches").select("*").execute().data or []
    mp_map = _get_match_participants_map(db, [str(m["id"]) for m in existing])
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


# ----------------------------------------------------------------------------
# Dynamic Score Submission & Auto-Advancement
# ----------------------------------------------------------------------------
@app.post("/api/matches/{match_id}/score")
def submit_match_score(
    match_id: UUID,
    body: ScoreSubmissionRequest,
    user: AuthUser = Depends(require_roles("admin", "scorekeeper")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    match = _fetch_one(db, "matches", str(match_id), "Match")
    sport = _fetch_one(db, "sports", str(match["sport_id"]), "Sport")

    try:
        evaluated = evaluate_match_score(
            scoring_type=sport["scoring_type"],
            rules_config=sport.get("rules_config") or {},
            payload=body.payload.model_dump(exclude_none=True, mode="json"),
            finalize=body.finalize,
        )
    except ScoreValidationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    winner_team_id: Optional[str] = None
    if evaluated.winner_side == "team_a":
        winner_team_id = match.get("team_a_id")
    elif evaluated.winner_side == "team_b":
        winner_team_id = match.get("team_b_id")

    match_update = {
        "score_details": evaluated.score_details,
        "winner_team_id": winner_team_id,
        "is_draw": evaluated.is_draw,
        "status": evaluated.status,
        "updated_by": user.id,
    }
    updated_match = db.table("matches").update(match_update).eq("id", str(match_id)).execute().data[0]

    # Sync normalized match_participants rows for multi-lane / judged events
    if evaluated.participant_results:
        existing_parts = (
            db.table("match_participants").select("*").eq("match_id", str(match_id)).execute().data or []
        )
        by_id = {str(p["id"]): p for p in existing_parts}
        by_athlete = {str(p["athlete_id"]): p for p in existing_parts if p.get("athlete_id")}
        by_team = {str(p["team_id"]): p for p in existing_parts if p.get("team_id")}

        for entry in evaluated.participant_results:
            target = None
            if entry.get("participant_id") and entry["participant_id"] in by_id:
                target = by_id[entry["participant_id"]]
            elif entry.get("athlete_id") and entry["athlete_id"] in by_athlete:
                target = by_athlete[entry["athlete_id"]]
            elif entry.get("team_id") and entry["team_id"] in by_team:
                target = by_team[entry["team_id"]]

            part_fields = {
                "lane_or_order": entry.get("lane"),
                "result_value": entry.get("result_value"),
                "result_display": entry.get("result_display"),
                "placement": entry.get("placement"),
                "points_awarded": entry.get("points_awarded", 0),
                "status": entry.get("status", "finished"),
            }
            if target:
                db.table("match_participants").update(part_fields).eq("id", target["id"]).execute()
            elif entry.get("athlete_id") or entry.get("team_id"):
                db.table("match_participants").insert(
                    {
                        "match_id": str(match_id),
                        "athlete_id": entry.get("athlete_id"),
                        "team_id": entry.get("team_id"),
                        **part_fields,
                    }
                ).execute()

    # Auto-advance winner in Single-Elimination brackets
    advanced_match = None
    if body.finalize and winner_team_id and match.get("next_match_id") and match.get("next_match_slot"):
        slot_col = match["next_match_slot"]
        if slot_col in ("team_a", "team_b"):
            adv_res = (
                db.table("matches")
                .update({f"{slot_col}_id": winner_team_id})
                .eq("id", match["next_match_id"])
                .execute()
            )
            if adv_res.data:
                advanced_match = adv_res.data[0]

    updated_match["participants"] = (
        db.table("match_participants").select("*").eq("match_id", str(match_id)).execute().data or []
    )
    return {
        "match": updated_match,
        "advanced_next_match": advanced_match,
    }


# ----------------------------------------------------------------------------
# Automated Standings & Leaderboards
# ----------------------------------------------------------------------------
@app.get("/api/standings/{sport_id}")
def get_sport_standings(
    sport_id: UUID,
    tournament_id: Optional[UUID] = Query(None),
    division: Optional[str] = Query(None),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    sport = _fetch_one(db, "sports", str(sport_id), "Sport")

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
    if sport.get("scoring_type") in ("time_asc", "distance_desc", "judged_score"):
        try:
            athletes = db.table("athletes").select("id,full_name").execute().data or []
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


# ----------------------------------------------------------------------------
# Equipment Inventory & Announcements
# ----------------------------------------------------------------------------
@app.get("/api/equipment")
def list_equipment(
    _user: AuthUser = Depends(get_current_user),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    return db.table("equipment").select("*").order("name").execute().data or []


@app.post("/api/equipment", status_code=status.HTTP_201_CREATED)
def create_equipment(
    body: EquipmentCreate,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    payload = body.model_dump(mode="json")
    payload["status"] = "available" if (body.available_quantity or 0) > 0 else "checked_out"
    return db.table("equipment").insert(payload).execute().data[0]


@app.post("/api/equipment/{equipment_id}/checkout")
def checkout_equipment(
    equipment_id: UUID,
    body: EquipmentActionRequest,
    user: AuthUser = Depends(require_roles("admin", "coach", "scorekeeper")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    item = _fetch_one(db, "equipment", str(equipment_id), "Equipment")
    avail = int(item["available_quantity"])
    if body.quantity > avail:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Only {avail} unit(s) available for '{item['name']}' (requested {body.quantity}).",
        )
    new_avail = avail - body.quantity
    new_status = "available" if new_avail > 0 else "checked_out"
    updated = (
        db.table("equipment")
        .update(
            {
                "available_quantity": new_avail,
                "status": new_status,
                "checked_out_by": user.id,
                "checked_out_to_team_id": str(body.team_id) if body.team_id else item.get("checked_out_to_team_id"),
                "checked_out_at": datetime.now(timezone.utc).isoformat(),
            }
        )
        .eq("id", str(equipment_id))
        .execute()
        .data[0]
    )
    db.table("equipment_logs").insert(
        {
            "equipment_id": str(equipment_id),
            "action": "check_out",
            "quantity": body.quantity,
            "actor_id": user.id,
            "borrower_name": body.borrower_name or user.full_name,
            "team_id": str(body.team_id) if body.team_id else None,
            "notes": body.notes,
        }
    ).execute()
    return updated


@app.post("/api/equipment/{equipment_id}/checkin")
def checkin_equipment(
    equipment_id: UUID,
    body: EquipmentActionRequest,
    user: AuthUser = Depends(require_roles("admin", "coach", "scorekeeper")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    item = _fetch_one(db, "equipment", str(equipment_id), "Equipment")
    avail = int(item["available_quantity"])
    total = int(item["total_quantity"])
    if avail + body.quantity > total:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot check in {body.quantity} unit(s): would exceed total inventory ({total}).",
        )
    new_avail = avail + body.quantity
    updated = (
        db.table("equipment")
        .update({"available_quantity": new_avail, "status": "available"})
        .eq("id", str(equipment_id))
        .execute()
        .data[0]
    )
    db.table("equipment_logs").insert(
        {
            "equipment_id": str(equipment_id),
            "action": "check_in",
            "quantity": body.quantity,
            "actor_id": user.id,
            "borrower_name": body.borrower_name or user.full_name,
            "team_id": str(body.team_id) if body.team_id else None,
            "notes": body.notes,
        }
    ).execute()
    return updated


@app.get("/api/equipment/logs")
def list_equipment_logs(
    _user: AuthUser = Depends(get_current_user),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    return db.table("equipment_logs").select("*").order("created_at", desc=True).limit(100).execute().data or []


@app.get("/api/announcements")
def list_announcements(
    user: Optional[AuthUser] = Depends(get_optional_user),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = (
        db.table("announcements")
        .select("*")
        .order("is_pinned", desc=True)
        .order("published_at", desc=True)
        .execute()
        .data
        or []
    )
    if user and user.role == "admin":
        return rows
    role = user.role if user else "all"
    return [r for r in rows if r.get("target_role") in ("all", role)]


@app.post("/api/announcements", status_code=status.HTTP_201_CREATED)
def create_announcement(
    body: AnnouncementCreate,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    payload = body.model_dump(mode="json")
    payload["author_id"] = user.id
    return db.table("announcements").insert(payload).execute().data[0]


@app.delete("/api/announcements/{announcement_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_announcement(
    announcement_id: UUID,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    _fetch_one(db, "announcements", str(announcement_id), "Announcement")
    db.table("announcements").delete().eq("id", str(announcement_id)).execute()


# ----------------------------------------------------------------------------
# CSV Report Exports
# ----------------------------------------------------------------------------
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


@app.get("/api/reports/standings.csv")
def export_standings_csv(
    sport_id: UUID = Query(...),
    tournament_id: Optional[UUID] = Query(None),
    division: Optional[str] = Query(None),
    db: Any = Depends(get_db),
) -> StreamingResponse:
    standings = get_sport_standings(sport_id=sport_id, tournament_id=tournament_id, division=division, db=db)
    slug = _slugify(standings.get("sport_name") or "sport")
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


@app.get("/api/reports/schedule.csv")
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


@app.get("/api/reports/athletes.csv")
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
