"""Sports Catalog and Tournaments router."""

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
        get_db,
        log_activity,
        require_roles,
        safe_select_rows,
        slugify,
    )
    from ..models import SportCreate, SportUpdate, TournamentCreate, TournamentUpdate
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent.parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from dependencies import (
        AuthUser,
        execute_with_optional_columns,
        fetch_one,
        get_db,
        log_activity,
        require_roles,
        safe_select_rows,
        slugify,
    )
    from models import SportCreate, SportUpdate, TournamentCreate, TournamentUpdate

router = APIRouter(tags=["sports"])


@router.get("/api/sports")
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


@router.post("/api/sports", status_code=status.HTTP_201_CREATED)
def create_sport(
    body: SportCreate,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    slug = slugify(body.slug or body.name)
    existing = db.table("sports").select("id").eq("slug", slug).limit(1).execute()
    if existing.data:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Sport '{body.name}' already exists.")

    default_scales = {
        "major": {"champion": 100, "first": 75, "second": 50, "third": 25},
        "minor": {"champion": 50, "first": 35, "second": 25, "third": 15},
        "swimming": {"champion": 30, "first": 20, "second": 10, "third": 5},
    }
    sport_code = (body.sport_code or slug.replace("-", ""))[:8].upper()
    payload = {
        "name": body.name.strip(),
        "sport_code": sport_code,
        "slug": slug,
        "category": body.category.value,
        "participant_type": body.participant_type.value,
        "scoring_type": body.scoring_type.value,
        "min_players": body.min_players,
        "max_players": body.max_players,
        "divisions": body.divisions,
        "rules_config": body.rules_config,
        "event_tier": body.event_tier,
        "point_scale": body.point_scale or default_scales.get(body.event_tier, default_scales["minor"]),
        "description": body.description,
        "is_active": body.is_active,
        "created_by": user.id,
    }
    res = execute_with_optional_columns(
        lambda p: db.table("sports").insert(p).execute(),
        payload,
        {"sport_code", "description"},
    )
    created = res.data[0]
    log_activity(db, user, "SPORT_CREATED", "sport", str(created["id"]), f"Added sport {created['name']}")
    return created


@router.patch("/api/sports/{sport_id}")
def update_sport(
    sport_id: UUID,
    body: SportUpdate,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    current = fetch_one(db, "sports", str(sport_id), "Sport")
    updates = body.model_dump(exclude_none=True, mode="json")
    min_p = updates.get("min_players", current["min_players"])
    max_p = updates.get("max_players", current["max_players"])
    if max_p < min_p:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="max_players cannot be less than min_players.")
    if not updates:
        return current
    res = execute_with_optional_columns(
        lambda p: db.table("sports").update(p).eq("id", str(sport_id)).execute(),
        updates,
        {"sport_code", "description"},
    )
    updated = res.data[0] if res.data else current
    log_activity(db, user, "SPORT_UPDATED", "sport", str(sport_id), f"Updated sport {updated['name']}")
    return updated


def _enrich_tournaments(db: Any, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    sports_rows = db.table("sports").select("id,name,sport_code,category,scoring_type").execute().data or []
    sports_by_id = {str(s["id"]): s for s in sports_rows}
    es_rows, _ = safe_select_rows(db, "event_sports", lambda q: q.select("event_id,sport_id"))
    es_map: dict[str, list[str]] = {}
    for row in es_rows:
        es_map.setdefault(str(row["event_id"]), []).append(str(row["sport_id"]))

    enriched: list[dict[str, Any]] = []
    for t in rows:
        item = dict(t)
        raw_ids = list(item.get("included_sport_ids") or [])
        for sid in es_map.get(str(item["id"]), []):
            if sid not in raw_ids:
                raw_ids.append(sid)
        if not raw_ids and item.get("sport_id") and str(item["sport_id"]) not in raw_ids:
            raw_ids.append(str(item["sport_id"]))
        item["included_sport_ids"] = [str(s) for s in raw_ids]
        item["included_sports"] = [sports_by_id[s] for s in item["included_sport_ids"] if s in sports_by_id]
        enriched.append(item)
    return enriched


def _sync_event_sports(db: Any, event_id: str, sport_ids: list[str]) -> None:
    try:
        db.table("event_sports").delete().eq("event_id", event_id).execute()
        if sport_ids:
            rows = [{"event_id": event_id, "sport_id": sid} for sid in sport_ids]
            db.table("event_sports").insert(rows).execute()
    except Exception:
        pass


@router.get("/api/tournaments")
def list_tournaments(db: Any = Depends(get_db)) -> list[dict[str, Any]]:
    res = db.table("tournaments").select("*").order("start_date", desc=True).execute()
    return _enrich_tournaments(db, res.data or [])


@router.post("/api/tournaments", status_code=status.HTTP_201_CREATED)
def create_tournament(
    body: TournamentCreate,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    sport_ids = [str(s) for s in body.included_sport_ids]
    if body.sport_id and str(body.sport_id) not in sport_ids:
        sport_ids.insert(0, str(body.sport_id))
    for sid in sport_ids:
        fetch_one(db, "sports", sid, "Sport")

    payload = body.model_dump(mode="json")
    payload["included_sport_ids"] = sport_ids
    if sport_ids and not payload.get("sport_id"):
        payload["sport_id"] = sport_ids[0]

    res = execute_with_optional_columns(
        lambda p: db.table("tournaments").insert(p).execute(),
        payload,
        {"sport_id", "category_name", "format", "included_sport_ids"},
    )
    created = res.data[0]
    _sync_event_sports(db, str(created["id"]), sport_ids)
    log_activity(
        db,
        user,
        "EVENT_CREATED",
        "tournament",
        str(created["id"]),
        f"Created event {created['name']} with {len(sport_ids)} included sport(s)",
    )
    return _enrich_tournaments(db, [created])[0]


@router.patch("/api/tournaments/{tournament_id}")
def update_tournament(
    tournament_id: UUID,
    body: TournamentUpdate,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    current = fetch_one(db, "tournaments", str(tournament_id), "Tournament")
    updates = body.model_dump(exclude_unset=True, mode="json")
    start_val = updates.get("start_date", current.get("start_date"))
    end_val = updates.get("end_date", current.get("end_date"))
    if start_val and end_val and str(end_val) < str(start_val):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="end_date must be on or after start_date.")

    sport_ids: Optional[list[str]] = None
    if "included_sport_ids" in updates and updates["included_sport_ids"] is not None:
        sport_ids = [str(s) for s in updates["included_sport_ids"]]
        for sid in sport_ids:
            fetch_one(db, "sports", sid, "Sport")
        updates["included_sport_ids"] = sport_ids
        if sport_ids:
            updates.setdefault("sport_id", sport_ids[0])
    elif updates.get("sport_id"):
        fetch_one(db, "sports", str(updates["sport_id"]), "Sport")

    if updates:
        res = execute_with_optional_columns(
            lambda p: db.table("tournaments").update(p).eq("id", str(tournament_id)).execute(),
            updates,
            {"sport_id", "category_name", "format", "included_sport_ids"},
        )
        updated = res.data[0] if res.data else current
    else:
        updated = current

    if sport_ids is not None:
        _sync_event_sports(db, str(tournament_id), sport_ids)

    log_activity(db, user, "EVENT_UPDATED", "tournament", str(tournament_id), f"Updated event {updated['name']}")
    return _enrich_tournaments(db, [updated])[0]


@router.delete("/api/tournaments/{tournament_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_tournament(
    tournament_id: UUID,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    current = fetch_one(db, "tournaments", str(tournament_id), "Tournament")
    db.table("tournaments").delete().eq("id", str(tournament_id)).execute()
    log_activity(db, user, "TOURNAMENT_DELETED", "tournament", str(tournament_id), f"Deleted tournament {current['name']}")
