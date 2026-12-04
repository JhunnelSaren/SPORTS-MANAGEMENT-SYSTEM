"""School Palaro Overall Tabulation & Point System router."""

from __future__ import annotations

import sys
from typing import Any, Optional
from uuid import UUID
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query, status

if __package__ and "." in __package__:
    from ..dependencies import AuthUser, fetch_one, get_db, require_roles
    from ..models import DelegationCreate, PalaroEventCreate, PalaroScoresUpsertRequest
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent.parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from dependencies import AuthUser, fetch_one, get_db, require_roles
    from models import DelegationCreate, PalaroEventCreate, PalaroScoresUpsertRequest

router = APIRouter(tags=["tabulation"])

PALARO_POINT_SYSTEMS: dict[str, dict[str, Any]] = {
    "major": {
        "label": "Major Events",
        "champion": 100,
        "first": 75,
        "second": 50,
        "third": 25,
    },
    "minor": {
        "label": "Minor Events",
        "champion": 50,
        "first": 35,
        "second": 25,
        "third": 15,
    },
    "swimming": {
        "label": "Swimming Events",
        "champion": 30,
        "first": 20,
        "second": 10,
        "third": 5,
    },
}


def _resolve_tournament_id(db: Any, tournament_id: Optional[UUID]) -> str:
    if tournament_id:
        return str(tournament_id)
    rows = db.table("tournaments").select("id,status").order("start_date", desc=True).execute().data or []
    active = next((r for r in rows if r.get("status") == "active"), None)
    chosen = active or (rows[0] if rows else None)
    if not chosen:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No tournament found.")
    return str(chosen["id"])


def _num(val: Any) -> float | int:
    f = float(val or 0)
    return int(f) if f.is_integer() else round(f, 2)


def build_tabulation_summary(
    db: Any,
    tournament_id: Optional[UUID] = None,
    tier: Optional[str] = None,
) -> dict[str, Any]:
    t_id = _resolve_tournament_id(db, tournament_id)
    tournaments = db.table("tournaments").select("*").eq("id", t_id).limit(1).execute().data or []
    tournament = tournaments[0] if tournaments else {"id": t_id, "name": "Tournament"}

    delegations = (
        db.table("delegations")
        .select("*")
        .eq("tournament_id", t_id)
        .order("display_order")
        .execute()
        .data
        or []
    )

    ev_query = (
        db.table("palaro_events")
        .select("*")
        .eq("tournament_id", t_id)
        .order("event_order")
    )
    all_events = ev_query.execute().data or []
    event_ids = [str(e["id"]) for e in all_events]

    scores = (
        db.table("palaro_scores").select("*").in_("event_id", event_ids).execute().data or []
        if event_ids
        else []
    )
    scores_by_event: dict[str, dict[str, dict[str, Any]]] = {}
    for sc in scores:
        eid = str(sc["event_id"])
        did = str(sc["delegation_id"])
        scores_by_event.setdefault(eid, {})[did] = sc

    # Accumulate overall totals per delegation across ALL tiers (major + minor + swimming)
    board: dict[str, dict[str, Any]] = {}
    for d in delegations:
        did = str(d["id"])
        board[did] = {
            "delegation_id": did,
            "name": d["name"],
            "short_code": d.get("short_code", ""),
            "color_hex": d.get("color_hex", "#2563eb"),
            "display_order": int(d.get("display_order") or 1),
            "major_points": 0.0,
            "minor_points": 0.0,
            "swimming_points": 0.0,
            "total_points": 0.0,
            "champions": 0,
            "events_scored": 0,
        }

    formatted_events: list[dict[str, Any]] = []
    for ev in all_events:
        eid = str(ev["id"])
        ev_tier = ev.get("event_tier", "minor")
        ev_scores_map = scores_by_event.get(eid, {})
        cell_scores: dict[str, dict[str, Any]] = {}

        for did, stats in board.items():
            row = ev_scores_map.get(did)
            pts = float(row["points"]) if row and row.get("points") is not None else 0.0
            placement = row.get("placement") if row else None
            if pts > 0:
                stats["total_points"] += pts
                stats["events_scored"] += 1
                if ev_tier == "major":
                    stats["major_points"] += pts
                elif ev_tier == "swimming":
                    stats["swimming_points"] += pts
                else:
                    stats["minor_points"] += pts
                if placement == "champion":
                    stats["champions"] += 1
            cell_scores[did] = {
                "placement": placement,
                "points": _num(pts) if pts > 0 else 0,
                "notes": row.get("notes") if row else None,
            }

        if tier and ev_tier != tier:
            continue

        formatted_events.append(
            {
                "id": eid,
                "tournament_id": str(ev["tournament_id"]),
                "sport_id": str(ev["sport_id"]) if ev.get("sport_id") else None,
                "name": ev["name"],
                "event_tier": ev_tier,
                "point_scale": ev.get("point_scale") or PALARO_POINT_SYSTEMS.get(ev_tier, PALARO_POINT_SYSTEMS["minor"]),
                "event_order": int(ev.get("event_order") or 1),
                "status": ev.get("status", "completed"),
                "scores": cell_scores,
            }
        )

    leaderboard = sorted(
        board.values(),
        key=lambda r: (-r["total_points"], -r["champions"], r["display_order"]),
    )
    prev_score = None
    current_rank = 0
    for idx, row in enumerate(leaderboard, start=1):
        if prev_score is None or row["total_points"] != prev_score:
            current_rank = idx
            prev_score = row["total_points"]
        row["rank"] = current_rank
        row["total_points"] = _num(row["total_points"])
        row["major_points"] = _num(row["major_points"])
        row["minor_points"] = _num(row["minor_points"])
        row["swimming_points"] = _num(row["swimming_points"])

    return {
        "tournament": tournament,
        "point_systems": PALARO_POINT_SYSTEMS,
        "delegations": delegations,
        "events": formatted_events,
        "total_events_count": len(all_events),
        "leaderboard": leaderboard,
    }


@router.get("/api/tabulation")
def get_palaro_tabulation(
    tournament_id: Optional[UUID] = Query(None),
    tier: Optional[str] = Query(None),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    return build_tabulation_summary(db, tournament_id=tournament_id, tier=tier)


@router.post("/api/tabulation/delegations", status_code=status.HTTP_201_CREATED)
def create_delegation(
    body: DelegationCreate,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    t_id = _resolve_tournament_id(db, body.tournament_id)
    payload = {
        "tournament_id": t_id,
        "name": body.name.strip(),
        "short_code": body.short_code.strip().upper(),
        "color_hex": body.color_hex.strip(),
        "display_order": body.display_order,
    }
    return db.table("delegations").insert(payload).execute().data[0]


@router.post("/api/tabulation/events", status_code=status.HTTP_201_CREATED)
def create_palaro_event(
    body: PalaroEventCreate,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    t_id = _resolve_tournament_id(db, body.tournament_id)
    existing = db.table("palaro_events").select("id,event_order").eq("tournament_id", t_id).execute().data or []
    next_order = body.event_order or (max((int(e.get("event_order") or 0) for e in existing), default=0) + 1)

    default_scale = PALARO_POINT_SYSTEMS[body.event_tier]
    scale = body.point_scale or {
        "champion": default_scale["champion"],
        "first": default_scale["first"],
        "second": default_scale["second"],
        "third": default_scale["third"],
    }
    payload = {
        "tournament_id": t_id,
        "sport_id": str(body.sport_id) if body.sport_id else None,
        "name": body.name.strip(),
        "event_tier": body.event_tier,
        "point_scale": scale,
        "event_order": next_order,
        "status": body.status,
    }
    return db.table("palaro_events").insert(payload).execute().data[0]


@router.put("/api/tabulation/events/{event_id}/scores")
def upsert_palaro_event_scores(
    event_id: UUID,
    body: PalaroScoresUpsertRequest,
    user: AuthUser = Depends(require_roles("admin", "scorekeeper")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    event = fetch_one(db, "palaro_events", str(event_id), "Palaro event")
    scale = event.get("point_scale") or PALARO_POINT_SYSTEMS.get(event.get("event_tier", "minor"), PALARO_POINT_SYSTEMS["minor"])

    existing_scores = db.table("palaro_scores").select("*").eq("event_id", str(event_id)).execute().data or []
    by_delegation = {str(s["delegation_id"]): s for s in existing_scores}

    for entry in body.entries:
        did = str(entry.delegation_id)
        if entry.points is not None:
            pts = float(entry.points)
        elif entry.placement and entry.placement in scale:
            pts = float(scale[entry.placement])
        else:
            pts = 0.0

        row_fields = {
            "placement": entry.placement if pts > 0 else None,
            "points": pts,
            "notes": entry.notes,
            "updated_by": user.id,
        }
        if did in by_delegation:
            db.table("palaro_scores").update(row_fields).eq("id", by_delegation[did]["id"]).execute()
        elif pts > 0 or entry.notes:
            db.table("palaro_scores").insert(
                {
                    "event_id": str(event_id),
                    "delegation_id": did,
                    **row_fields,
                }
            ).execute()

    db.table("palaro_events").update({"status": body.status}).eq("id", str(event_id)).execute()
    return build_tabulation_summary(db, tournament_id=UUID(str(event["tournament_id"])))


@router.delete("/api/tabulation/events/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_palaro_event(
    event_id: UUID,
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> None:
    fetch_one(db, "palaro_events", str(event_id), "Palaro event")
    db.table("palaro_events").delete().eq("id", str(event_id)).execute()
