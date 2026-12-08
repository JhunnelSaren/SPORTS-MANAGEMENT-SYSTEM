"""Audit logs, sorted schedule priority queue, bracket tree, and schema health router."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query

if __package__ and "." in __package__:
    from ..dependencies import AuthUser, get_db, require_roles, safe_select_rows
    from ..services.domain import SportsManagementService, TournamentBracketTree
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent.parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from dependencies import AuthUser, get_db, require_roles, safe_select_rows
    from services.domain import SportsManagementService, TournamentBracketTree

router = APIRouter(tags=["audit"])


@router.get("/api/audit-logs")
def list_audit_logs(
    entity_type: Optional[str] = Query(None),
    action: Optional[str] = Query(None),
    actor_role: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    limit: int = Query(200, ge=1, le=500),
    _user: AuthUser = Depends(require_roles("admin")),
    db: Any = Depends(get_db),
) -> list[dict[str, Any]]:
    rows, available = safe_select_rows(
        db,
        "activity_logs",
        lambda q: q.select("*").order("created_at", desc=True).limit(limit),
    )
    if not available:
        return []
    q_txt = (search or "").strip().lower()
    results: list[dict[str, Any]] = []
    for row in rows:
        if entity_type and str(row.get("entity_type") or "") != entity_type:
            continue
        if action and str(row.get("action") or "") != action:
            continue
        if actor_role and str(row.get("actor_role") or "") != actor_role:
            continue
        if q_txt:
            hay = f"{row.get('action','')} {row.get('actor_name','')} {row.get('summary','')} {row.get('reason','')}".lower()
            if q_txt not in hay:
                continue
        results.append(row)
    return results


@router.get("/api/schedule/sorted-queue")
def get_sorted_schedule_queue(
    tournament_id: Optional[UUID] = Query(None),
    sport_id: Optional[UUID] = Query(None),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    query = db.table("matches").select("*")
    if tournament_id:
        query = query.eq("tournament_id", str(tournament_id))
    if sport_id:
        query = query.eq("sport_id", str(sport_id))
    matches = query.execute().data or []
    athletes = db.table("athletes").select("*").execute().data or []

    service = SportsManagementService(athletes=athletes, matches=matches)
    bracket = TournamentBracketTree(
        [m for m in service.sorted_matches if m.get("match_format") == "single_elimination"]
    )
    return {
        "total_matches": len(service.sorted_matches),
        "priority_upcoming_queue": service.upcoming_heap.pop_all_sorted(),
        "merge_sorted_matches": service.sorted_matches,
        "venue_load_graph": {k: len(v) for k, v in service.schedule_graph.venue_matches.items()},
        "bracket_tree": bracket.to_summary(),
    }


@router.get("/api/schema-status")
def check_proposal_schema_status(db: Any = Depends(get_db)) -> dict[str, Any]:
    tables = ["event_sports", "tournament_registrations", "attendance", "player_statistics", "activity_logs", "site_settings"]
    status_map: dict[str, bool] = {}
    for table in tables:
        _, available = safe_select_rows(db, table, lambda q: q.select("id").limit(1))
        status_map[table] = available
    missing = [name for name, ok in status_map.items() if not ok]
    return {
        "proposal_migration_ready": len(missing) == 0,
        "tables": status_map,
        "missing_tables": missing,
    }
