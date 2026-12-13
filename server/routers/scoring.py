"""Dynamic score submission & single-elimination bracket advancement router."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status

if __package__ and "." in __package__:
    from ..dependencies import AuthUser, fetch_one, get_db, log_activity, require_roles
    from ..models import ScoreSubmissionRequest
    from ..services.scoring_engine import ScoreValidationError, evaluate_match_score
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent.parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from dependencies import AuthUser, fetch_one, get_db, log_activity, require_roles
    from models import ScoreSubmissionRequest
    from services.scoring_engine import ScoreValidationError, evaluate_match_score

router = APIRouter(tags=["scoring"])


@router.post("/api/matches/{match_id}/score")
def submit_match_score(
    match_id: UUID,
    body: ScoreSubmissionRequest,
    user: AuthUser = Depends(require_roles("admin", "scorekeeper")),
    db: Any = Depends(get_db),
) -> dict[str, Any]:
    match = fetch_one(db, "matches", str(match_id), "Match")
    sport = fetch_one(db, "sports", str(match["sport_id"]), "Sport")

    was_completed = match.get("status") == "completed"
    correction_reason = (body.correction_reason or "").strip() or None
    if was_completed and not correction_reason:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Completed match results cannot be modified without an audit correction_reason.",
        )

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
            next_match = fetch_one(db, "matches", str(match["next_match_id"]), "Next match")
            slot_key = f"{slot_col}_id"
            current_next_team = next_match.get(slot_key)
            if (
                next_match.get("status") == "completed"
                and current_next_team
                and str(current_next_team) != str(winner_team_id)
            ):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Downstream bracket match is already completed with a different advancing team. Correct or re-open the downstream match first.",
                )
            next_patch: dict[str, Any] = {slot_key: winner_team_id}
            if next_match.get("status") == "live" and current_next_team and str(current_next_team) != str(winner_team_id):
                next_patch["status"] = "scheduled"
                next_patch["score_details"] = {}
            adv_res = (
                db.table("matches")
                .update(next_patch)
                .eq("id", match["next_match_id"])
                .execute()
            )
            if adv_res.data:
                advanced_match = adv_res.data[0]

    updated_match["participants"] = (
        db.table("match_participants").select("*").eq("match_id", str(match_id)).execute().data or []
    )
    action_name = "SCORE_CORRECTED" if was_completed else ("SCORE_FINALIZED" if body.finalize else "SCORE_SAVED")
    log_activity(
        db,
        user,
        action=action_name,
        entity_type="match",
        entity_id=str(match_id),
        summary=f"{sport['name']}: saved score summary ({evaluated.score_details.get('summary', updated_match['status'])})",
        reason=correction_reason,
    )
    return {
        "match": updated_match,
        "advanced_next_match": advanced_match,
    }
