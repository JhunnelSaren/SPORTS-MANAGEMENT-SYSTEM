"""Sports Catalog and Tournaments router with event-level participating team auto-enrollment."""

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

_DEFAULT_TEAM_PALETTE = [
    "#113b67",
    "#d97706",
    "#18181b",
    "#dc2626",
    "#475569",
    "#0d9488",
    "#2563eb",
    "#7c3aed",
]


def _make_short_code(name: str, explicit: Optional[str] = None) -> str:
    if explicit and explicit.strip():
        return re.sub(r"[^A-Za-z0-9]", "", explicit.strip())[:8].upper() or "TM"
    words = [w for w in re.split(r"[^A-Za-z0-9]+", name.strip()) if w]
    if len(words) >= 2:
        code = "".join(w[0] for w in words[:4]).upper()
        if len(code) >= 2:
            return code
    return (re.sub(r"[^A-Za-z0-9]", "", name)[:4] or "TM").upper()


def _normalize_event_teams(raw_teams: list[Any]) -> list[dict[str, Any]]:
    seen: set[str] = set()
    cleaned: list[dict[str, Any]] = []
    for idx, item in enumerate(raw_teams or []):
        data = item.model_dump(mode="json") if hasattr(item, "model_dump") else dict(item)
        name = str(data.get("name") or "").strip()
        if len(name) < 2:
            continue
        key = name.lower()
        if key in seen:
            continue
        seen.add(key)
        color = str(data.get("color_hex") or "").strip() or _DEFAULT_TEAM_PALETTE[idx % len(_DEFAULT_TEAM_PALETTE)]
        if not re.match(r"^#[0-9a-fA-F]{3,8}$", color):
            color = _DEFAULT_TEAM_PALETTE[idx % len(_DEFAULT_TEAM_PALETTE)]
        cleaned.append(
            {
                "name": name,
                "short_code": _make_short_code(name, data.get("short_code")),
                "color_hex": color,
                "manager_name": str(data.get("manager_name") or "").strip() or None,
                "division": str(data.get("division") or "").strip() or None,
            }
        )
    return cleaned


def _sync_event_teams(
    db: Any,
    tournament_id: str,
    sport_ids: list[str],
    event_teams: list[dict[str, Any]],
    prune_unmatched: bool = False,
) -> int:
    """Sync event-level teams across included sports: add new, update metadata, and prune removed unreferenced teams."""
    sports_set = {str(s) for s in (sport_ids or [])}
    team_by_name = {tm["name"].lower(): tm for tm in (event_teams or [])}

    existing_teams = (
        db.table("teams")
        .select("id,sport_id,division,name,short_code,color_hex,manager_name,status")
        .eq("tournament_id", tournament_id)
        .execute()
        .data
        or []
    )

    if prune_unmatched:
        matches_rows = (
            db.table("matches")
            .select("team_a_id,team_b_id,winner_team_id")
            .eq("tournament_id", tournament_id)
            .execute()
            .data
            or []
        )
        referenced_ids: set[str] = set()
        for m in matches_rows:
            for col in ("team_a_id", "team_b_id", "winner_team_id"):
                if m.get(col):
                    referenced_ids.add(str(m[col]))
        kept_teams: list[dict[str, Any]] = []
        for t in existing_teams:
            t_id = str(t["id"])
            t_name_key = str(t.get("name") or "").strip().lower()
            t_sid = str(t.get("sport_id") or "")
            still_in_event = t_sid in sports_set and t_name_key in team_by_name
            if not still_in_event and t.get("status") != "withdrawn" and t_id not in referenced_ids:
                try:
                    db.table("teams").delete().eq("id", t_id).execute()
                    continue
                except Exception:
                    pass
            kept_teams.append(t)
        existing_teams = kept_teams

    if not sport_ids or not event_teams:
        return 0

    sports_rows = db.table("sports").select("id,name,divisions").in_("id", sport_ids).execute().data or []
    sports_by_id = {str(s["id"]): s for s in sports_rows}

    existing_keys: dict[tuple[str, str], dict[str, Any]] = {}
    for t in existing_teams:
        if t.get("status") != "withdrawn":
            existing_keys[(str(t["sport_id"]), str(t.get("name") or "").strip().lower())] = t

    existing_regs, regs_available = safe_select_rows(
        db,
        "tournament_registrations",
        lambda q: q.select("team_id").eq("tournament_id", tournament_id),
    )
    registered_team_ids = {str(r["team_id"]) for r in existing_regs}

    created_count = 0
    for sid in sport_ids:
        sp = sports_by_id.get(str(sid))
        if not sp:
            continue
        divs = sp.get("divisions") or []
        default_div = str(divs[0]) if isinstance(divs, list) and divs else "Open"
        for tm in event_teams:
            key = (str(sid), tm["name"].lower())
            existing_row = existing_keys.get(key)
            if existing_row:
                meta_patch: dict[str, Any] = {}
                if existing_row.get("short_code") != tm["short_code"]:
                    meta_patch["short_code"] = tm["short_code"]
                if existing_row.get("color_hex") != (tm.get("color_hex") or "#113b67"):
                    meta_patch["color_hex"] = tm.get("color_hex") or "#113b67"
                if existing_row.get("manager_name") != tm.get("manager_name"):
                    meta_patch["manager_name"] = tm.get("manager_name")
                if meta_patch:
                    execute_with_optional_columns(
                        lambda p, tid=str(existing_row["id"]): db.table("teams").update(p).eq("id", tid).execute(),
                        meta_patch,
                        {"manager_name", "color_hex"},
                    )
                continue
            payload = {
                "tournament_id": tournament_id,
                "sport_id": str(sid),
                "name": tm["name"],
                "short_code": tm["short_code"],
                "division": tm.get("division") or default_div,
                "color_hex": tm.get("color_hex") or "#113b67",
                "manager_name": tm.get("manager_name"),
                "status": "active",
            }
            inserted = execute_with_optional_columns(
                lambda p: db.table("teams").insert(p).execute(),
                payload,
                {"manager_name", "color_hex"},
            ).data
            if inserted:
                created_count += 1
                existing_keys[key] = inserted[0]
                tid = str(inserted[0]["id"])
                if regs_available and tid not in registered_team_ids:
                    try:
                        db.table("tournament_registrations").insert(
                            {
                                "tournament_id": tournament_id,
                                "team_id": tid,
                                "status": "APPROVED",
                                "notes": "Auto-enrolled during event setup",
                            }
                        ).execute()
                        registered_team_ids.add(tid)
                    except Exception:
                        pass
    return created_count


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
        "divisions": body.divisions or ["Open"],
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
        {"sport_code", "description", "event_tier", "point_scale"},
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
    if "name" in updates:
        new_name = updates["name"].strip()
        new_slug = slugify(new_name)
        others = db.table("sports").select("id,name,slug").execute().data or []
        if any(
            str(s["id"]) != str(sport_id)
            and (str(s.get("slug") or "") == new_slug or str(s.get("name") or "").strip().lower() == new_name.lower())
            for s in others
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Sport '{new_name}' already exists.",
            )
        updates["name"] = new_name
        updates["slug"] = new_slug
    min_p = updates.get("min_players", current["min_players"])
    max_p = updates.get("max_players", current["max_players"])
    if max_p < min_p:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="max_players cannot be less than min_players.")
    if not updates:
        return current
    res = execute_with_optional_columns(
        lambda p: db.table("sports").update(p).eq("id", str(sport_id)).execute(),
        updates,
        {"sport_code", "description", "event_tier", "point_scale"},
    )
    updated = res.data[0] if res.data else current
    log_activity(db, user, "SPORT_UPDATED", "sport", str(sport_id), f"Updated sport {updated['name']}")
    return updated


@router.delete("/api/sports/{sport_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_sport(
    sport_id: UUID,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    current = fetch_one(db, "sports", str(sport_id), "Sport")
    db.table("sports").delete().eq("id", str(sport_id)).execute()
    log_activity(db, user, "SPORT_DELETED", "sport", str(sport_id), f"Deleted sport {current['name']}")


def _enrich_tournaments(db: Any, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    sports_rows = (
        db.table("sports")
        .select("id,name,sport_code,category,participant_type,scoring_type,min_players,max_players,divisions,rules_config,description")
        .execute()
        .data
        or []
    )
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
        item["event_teams"] = item.get("event_teams") if isinstance(item.get("event_teams"), list) else []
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
    event_name = body.name.strip()
    existing_t = db.table("tournaments").select("id,name").execute().data or []
    if any(str(t.get("name") or "").strip().lower() == event_name.lower() for t in existing_t):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"An event named '{event_name}' already exists.",
        )

    sport_ids = list(dict.fromkeys(str(s) for s in body.included_sport_ids))
    if body.sport_id and str(body.sport_id) not in sport_ids:
        sport_ids.insert(0, str(body.sport_id))
    for sid in sport_ids:
        fetch_one(db, "sports", sid, "Sport")

    event_teams = _normalize_event_teams(body.event_teams)

    payload = body.model_dump(mode="json")
    payload["name"] = event_name
    payload["included_sport_ids"] = sport_ids
    payload["event_teams"] = event_teams
    if sport_ids and not payload.get("sport_id"):
        payload["sport_id"] = sport_ids[0]

    res = execute_with_optional_columns(
        lambda p: db.table("tournaments").insert(p).execute(),
        payload,
        {"sport_id", "category_name", "format", "included_sport_ids", "event_teams"},
    )
    created = res.data[0]
    _sync_event_sports(db, str(created["id"]), sport_ids)
    enrolled_teams = _sync_event_teams(db, str(created["id"]), sport_ids, event_teams)
    log_activity(
        db,
        user,
        "EVENT_CREATED",
        "tournament",
        str(created["id"]),
        f"Created event {created['name']} with {len(sport_ids)} sport(s) and {len(event_teams)} participating team(s) ({enrolled_teams} sport entries)",
    )
    result = _enrich_tournaments(db, [created])[0]
    result["enrolled_team_entries"] = enrolled_teams
    return result


@router.patch("/api/tournaments/{tournament_id}")
def update_tournament(
    tournament_id: UUID,
    body: TournamentUpdate,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    current = fetch_one(db, "tournaments", str(tournament_id), "Tournament")
    updates = body.model_dump(exclude_unset=True, mode="json")
    if "name" in updates and updates["name"] is not None:
        new_name = updates["name"].strip()
        existing_t = db.table("tournaments").select("id,name").execute().data or []
        if any(
            str(t["id"]) != str(tournament_id)
            and str(t.get("name") or "").strip().lower() == new_name.lower()
            for t in existing_t
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"An event named '{new_name}' already exists.",
            )
        updates["name"] = new_name
    start_val = updates.get("start_date", current.get("start_date"))
    end_val = updates.get("end_date", current.get("end_date"))
    if start_val and end_val and str(end_val) < str(start_val):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="end_date must be on or after start_date.")

    sport_ids: Optional[list[str]] = None
    if "included_sport_ids" in updates and updates["included_sport_ids"] is not None:
        sport_ids = list(dict.fromkeys(str(s) for s in updates["included_sport_ids"]))
        for sid in sport_ids:
            fetch_one(db, "sports", sid, "Sport")
        updates["included_sport_ids"] = sport_ids
        if sport_ids:
            updates.setdefault("sport_id", sport_ids[0])
    elif updates.get("sport_id"):
        fetch_one(db, "sports", str(updates["sport_id"]), "Sport")

    event_teams_clean: Optional[list[dict[str, Any]]] = None
    if "event_teams" in updates and updates["event_teams"] is not None:
        event_teams_clean = _normalize_event_teams(body.event_teams or [])
        updates["event_teams"] = event_teams_clean

    if updates:
        res = execute_with_optional_columns(
            lambda p: db.table("tournaments").update(p).eq("id", str(tournament_id)).execute(),
            updates,
            {"sport_id", "category_name", "format", "included_sport_ids", "event_teams"},
        )
        updated = res.data[0] if res.data else current
    else:
        updated = current

    if sport_ids is not None:
        _sync_event_sports(db, str(tournament_id), sport_ids)

    effective_sports = sport_ids if sport_ids is not None else [str(s) for s in (updated.get("included_sport_ids") or [])]
    effective_teams = event_teams_clean if event_teams_clean is not None else (updated.get("event_teams") or [])
    enrolled_added = 0
    if sport_ids is not None or event_teams_clean is not None:
        enrolled_added = _sync_event_teams(
            db,
            str(tournament_id),
            effective_sports,
            effective_teams,
            prune_unmatched=(event_teams_clean is not None),
        )

    log_activity(
        db,
        user,
        "EVENT_UPDATED",
        "tournament",
        str(tournament_id),
        f"Updated event {updated['name']}" + (f" (+{enrolled_added} team entries)" if enrolled_added else ""),
    )
    result = _enrich_tournaments(db, [updated])[0]
    result["enrolled_team_entries_added"] = enrolled_added
    return result


@router.delete("/api/tournaments/{tournament_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_tournament(
    tournament_id: UUID,
    user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    current = fetch_one(db, "tournaments", str(tournament_id), "Tournament")
    db.table("tournaments").delete().eq("id", str(tournament_id)).execute()
    log_activity(db, user, "EVENT_DELETED", "tournament", str(tournament_id), f"Deleted event {current['name']}")
