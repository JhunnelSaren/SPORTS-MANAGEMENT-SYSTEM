"""Dynamic universal sport scoring engine and standings calculator.

Supports all 4 universal sport categories and all 7 scoring types:
1. points         (Basketball, 3x3 Basketball, Football, Futsal, Softball, Baseball)
2. sets           (Volleyball, Beach Volleyball, Sepak Takraw, Badminton, Table Tennis, Lawn Tennis)
3. rounds         (Arnis, Taekwondo, Karate, Boxing)
4. time_asc       (Track & Field Sprints/Relays, Swimming, Cycling)
5. distance_desc  (Track & Field Jumps & Throws)
6. match_points   (Chess 1/0.5/0, Esports MLBB/Valorant/Dota 2)
7. judged_score   (Dancesport, Cheerleading)
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Optional


class ScoreValidationError(ValueError):
    """Raised when a submitted score payload violates sport rules."""


@dataclass
class EvaluatedScore:
    """Normalized evaluation result ready to persist to matches and match_participants."""

    score_details: dict[str, Any]
    winner_side: Optional[str]  # 'team_a' | 'team_b' | 'draw' | None
    is_draw: bool
    status: str  # 'live' | 'completed'
    participant_results: list[dict[str, Any]]


def parse_time_to_seconds(raw_value: Any) -> float:
    """Parse numeric seconds or formatted strings like '10.64s' or '1:04.25' into float seconds."""
    if isinstance(raw_value, (int, float)):
        val = float(raw_value)
        if val <= 0:
            raise ScoreValidationError("Recorded time must be greater than zero.")
        return round(val, 4)

    if not isinstance(raw_value, str):
        raise ScoreValidationError("Time value must be a number or string (e.g. '10.64' or '1:04.25').")

    cleaned = raw_value.strip().lower().rstrip("s").strip()
    if not cleaned:
        raise ScoreValidationError("Time string cannot be empty for a finished entry.")

    if ":" in cleaned:
        parts = cleaned.split(":")
        if len(parts) not in (2, 3):
            raise ScoreValidationError(f"Invalid time format '{raw_value}'. Use SS.ms or MM:SS.ms.")
        try:
            nums = [float(p) for p in parts]
        except ValueError as exc:
            raise ScoreValidationError(f"Invalid numeric segment in time '{raw_value}'.") from exc
        if any(n < 0 for n in nums):
            raise ScoreValidationError("Time components cannot be negative.")
        if len(nums) == 2:
            total = nums[0] * 60.0 + nums[1]
        else:
            total = nums[0] * 3600.0 + nums[1] * 60.0 + nums[2]
    else:
        try:
            total = float(cleaned)
        except ValueError as exc:
            raise ScoreValidationError(f"Invalid time value '{raw_value}'.") from exc

    if total <= 0:
        raise ScoreValidationError("Recorded time must be greater than zero.")
    return round(total, 4)


def format_seconds_display(seconds: float) -> str:
    """Format seconds nicely as '10.64s' or '1:04.25'."""
    if seconds >= 60.0:
        minutes = int(seconds // 60)
        rem = seconds - minutes * 60
        if minutes >= 60:
            hours = int(minutes // 60)
            rem_min = minutes % 60
            return f"{hours}:{rem_min:02d}:{rem:05.2f}"
        return f"{minutes}:{rem:05.2f}"
    return f"{seconds:.2f}s"


def _assign_competition_ranks(
    items: list[dict[str, Any]],
    metric_key: str,
    descending: bool,
    medal_points: list[float],
) -> None:
    """Assign 1-based competition rankings (1, 2, 2, 4 on ties) to finished entries."""
    finished = [item for item in items if item.get("status") == "finished" and item.get(metric_key) is not None]
    finished.sort(key=lambda x: x[metric_key], reverse=descending)

    prev_val = None
    prev_rank = 0
    for idx, item in enumerate(finished, start=1):
        val = item[metric_key]
        if prev_val is not None and abs(val - prev_val) < 1e-9:
            rank = prev_rank
        else:
            rank = idx
            prev_rank = rank
            prev_val = val
        item["placement"] = rank
        item["points_awarded"] = float(medal_points[rank - 1]) if rank - 1 < len(medal_points) else 0.0

    for item in items:
        if item.get("status") != "finished":
            item["placement"] = None
            item["points_awarded"] = 0.0


def _evaluate_points(
    payload: dict[str, Any],
    rules: dict[str, Any],
    finalize: bool,
) -> EvaluatedScore:
    a_periods = payload.get("team_a_periods")
    b_periods = payload.get("team_b_periods")

    if a_periods is not None or b_periods is not None:
        a_list = [int(x) for x in (a_periods or [])]
        b_list = [int(x) for x in (b_periods or [])]
        if len(a_list) != len(b_list):
            raise ScoreValidationError("Team A and Team B must have the same number of period scores.")
        if any(x < 0 for x in a_list + b_list):
            raise ScoreValidationError("Period scores cannot be negative.")
        total_a = sum(a_list)
        total_b = sum(b_list)
    else:
        total_a = payload.get("team_a_total")
        total_b = payload.get("team_b_total")
        if total_a is None or total_b is None:
            raise ScoreValidationError("Provide period scores or total scores for both sides.")
        total_a = int(total_a)
        total_b = int(total_b)
        if total_a < 0 or total_b < 0:
            raise ScoreValidationError("Scores cannot be negative.")
        a_list = [total_a]
        b_list = [total_b]

    forfeit_winner = payload.get("forfeit_winner_side")
    winner_side: Optional[str] = None
    is_draw = False

    if finalize:
        if forfeit_winner in ("team_a", "team_b"):
            winner_side = forfeit_winner
        elif total_a > total_b:
            winner_side = "team_a"
        elif total_b > total_a:
            winner_side = "team_b"
        else:
            if rules.get("allow_draw", False):
                winner_side = "draw"
                is_draw = True
            else:
                raise ScoreValidationError(
                    "Draws are not allowed for this sport. Add overtime points before finalizing."
                )

    details = {
        "scoring_type": "points",
        "team_a_periods": a_list,
        "team_b_periods": b_list,
        "team_a_total": total_a,
        "team_b_total": total_b,
        "winner_side": winner_side,
        "forfeit_winner_side": forfeit_winner,
        "notes": payload.get("notes"),
    }
    return EvaluatedScore(
        score_details=details,
        winner_side=winner_side,
        is_draw=is_draw,
        status="completed" if finalize else "live",
        participant_results=[],
    )


def _evaluate_sets(
    payload: dict[str, Any],
    rules: dict[str, Any],
    finalize: bool,
) -> EvaluatedScore:
    raw_sets = payload.get("sets") or []
    forfeit_winner = payload.get("forfeit_winner_side")

    if finalize and not raw_sets and not forfeit_winner:
        raise ScoreValidationError("At least one completed set must be entered before finalizing.")

    best_of = int(rules.get("best_of_sets", 3))
    needed_to_win = (best_of // 2) + 1
    base_target = int(rules.get("points_per_set", 21))
    deciding_target = int(rules.get("deciding_set_points", base_target))
    win_by = int(rules.get("win_by", 2))
    cap_points = rules.get("cap_points")
    tiebreak_allowed = bool(rules.get("tiebreak", False))

    normalized_sets: list[dict[str, int]] = []
    sets_won_a = 0
    sets_won_b = 0
    total_pts_a = 0
    total_pts_b = 0

    for idx, s in enumerate(raw_sets):
        a_pts = int(s.get("a", 0))
        b_pts = int(s.get("b", 0))
        if a_pts < 0 or b_pts < 0:
            raise ScoreValidationError("Set scores cannot be negative.")
        set_num = int(s.get("set_number", idx + 1))

        if finalize and not forfeit_winner:
            if a_pts == b_pts:
                raise ScoreValidationError(f"Set {set_num} cannot end in a tie ({a_pts}-{b_pts}).")
            target = deciding_target if (idx == best_of - 1) else base_target
            hi, lo = max(a_pts, b_pts), min(a_pts, b_pts)
            if hi < target:
                raise ScoreValidationError(
                    f"Set {set_num} winning score ({hi}) must reach at least {target} points."
                )
            cap_reached = cap_points is not None and hi >= int(cap_points)
            tiebreak_win = tiebreak_allowed and hi == target + 1 and lo == target
            if (hi - lo) < win_by and not cap_reached and not tiebreak_win:
                raise ScoreValidationError(
                    f"Set {set_num} ({a_pts}-{b_pts}) must win by at least {win_by} points."
                )

        if a_pts > b_pts:
            sets_won_a += 1
        elif b_pts > a_pts:
            sets_won_b += 1

        total_pts_a += a_pts
        total_pts_b += b_pts
        normalized_sets.append({"set_number": set_num, "a": a_pts, "b": b_pts})

    winner_side: Optional[str] = None
    if finalize:
        if forfeit_winner in ("team_a", "team_b"):
            winner_side = forfeit_winner
        else:
            if max(sets_won_a, sets_won_b) < needed_to_win:
                raise ScoreValidationError(
                    f"Best-of-{best_of} match requires {needed_to_win} sets won to finalize (currently {sets_won_a}-{sets_won_b})."
                )
            if sets_won_a == sets_won_b:
                raise ScoreValidationError("Sets won cannot be tied when finalizing a sets-based match.")
            winner_side = "team_a" if sets_won_a > sets_won_b else "team_b"

    details = {
        "scoring_type": "sets",
        "sets": normalized_sets,
        "sets_won_a": sets_won_a,
        "sets_won_b": sets_won_b,
        "total_points_a": total_pts_a,
        "total_points_b": total_pts_b,
        "winner_side": winner_side,
        "forfeit_winner_side": forfeit_winner,
        "notes": payload.get("notes"),
    }
    return EvaluatedScore(
        score_details=details,
        winner_side=winner_side,
        is_draw=False,
        status="completed" if finalize else "live",
        participant_results=[],
    )


def _evaluate_rounds(
    payload: dict[str, Any],
    rules: dict[str, Any],
    finalize: bool,
) -> EvaluatedScore:
    raw_rounds = payload.get("rounds") or []
    decision = (payload.get("decision") or "PTS").strip().upper()
    explicit_winner = payload.get("winner_side") or payload.get("forfeit_winner_side")

    stoppage_decisions = {"KO", "TKO", "RSC", "DQ", "WD", "KIKEN", "SHIKKAKU"}

    normalized_rounds: list[dict[str, Any]] = []
    total_a = 0.0
    total_b = 0.0
    for idx, rnd in enumerate(raw_rounds):
        a_val = float(rnd.get("a", 0))
        b_val = float(rnd.get("b", 0))
        if a_val < 0 or b_val < 0:
            raise ScoreValidationError("Round scores cannot be negative.")
        r_num = int(rnd.get("round", idx + 1))
        total_a += a_val
        total_b += b_val
        normalized_rounds.append({"round": r_num, "a": round(a_val, 2), "b": round(b_val, 2)})

    winner_side: Optional[str] = None
    if finalize:
        if decision in stoppage_decisions:
            if explicit_winner not in ("team_a", "team_b"):
                raise ScoreValidationError(f"Decision '{decision}' requires selecting the winning competitor.")
            winner_side = explicit_winner
        elif explicit_winner in ("team_a", "team_b"):
            winner_side = explicit_winner
        else:
            if not normalized_rounds:
                raise ScoreValidationError("Enter at least one round score or select a stoppage decision.")
            if total_a > total_b:
                winner_side = "team_a"
            elif total_b > total_a:
                winner_side = "team_b"
            else:
                raise ScoreValidationError(
                    "Round totals are tied. Specify a judge decision winner (e.g. SD / HANTEI / SENSHU)."
                )

    details = {
        "scoring_type": "rounds",
        "rounds": normalized_rounds,
        "total_a": round(total_a, 2),
        "total_b": round(total_b, 2),
        "decision": decision,
        "winner_side": winner_side,
        "notes": payload.get("notes"),
    }
    return EvaluatedScore(
        score_details=details,
        winner_side=winner_side,
        is_draw=False,
        status="completed" if finalize else "live",
        participant_results=[],
    )


def _evaluate_time_asc(
    payload: dict[str, Any],
    rules: dict[str, Any],
    finalize: bool,
) -> EvaluatedScore:
    raw_entries = payload.get("entries") or []
    if not raw_entries:
        raise ScoreValidationError("At least one race participant entry is required.")

    medal_points = [float(p) for p in rules.get("medal_points", [10, 8, 6, 5, 4, 3, 2, 1])]
    normalized: list[dict[str, Any]] = []

    for idx, entry in enumerate(raw_entries, start=1):
        status = str(entry.get("status") or "finished").lower()
        time_sec: Optional[float] = None
        display = status.upper()

        if status == "finished":
            raw_t = entry.get("time_seconds")
            if raw_t is None:
                raw_t = entry.get("time_str")
            if raw_t is None or str(raw_t).strip() == "":
                if finalize:
                    raise ScoreValidationError(
                        f"Lane {entry.get('lane', idx)} ({entry.get('name', 'Participant')}) needs a recorded time or DNS/DNF/DQ status."
                    )
                status = "registered"
                display = "PENDING"
            else:
                time_sec = parse_time_to_seconds(raw_t)
                display = format_seconds_display(time_sec)

        normalized.append(
            {
                "participant_id": str(entry["participant_id"]) if entry.get("participant_id") else None,
                "team_id": str(entry["team_id"]) if entry.get("team_id") else None,
                "athlete_id": str(entry["athlete_id"]) if entry.get("athlete_id") else None,
                "name": entry.get("name"),
                "lane": int(entry.get("lane") or idx),
                "time_seconds": time_sec,
                "result_value": time_sec,
                "result_display": display,
                "status": status,
                "placement": None,
                "points_awarded": 0.0,
            }
        )

    _assign_competition_ranks(normalized, metric_key="time_seconds", descending=False, medal_points=medal_points)

    first_place = next((e for e in normalized if e.get("placement") == 1), None)
    details = {
        "scoring_type": "time_asc",
        "unit": rules.get("unit", "seconds"),
        "entries": normalized,
        "winner_name": first_place.get("name") if first_place else None,
        "notes": payload.get("notes"),
    }
    return EvaluatedScore(
        score_details=details,
        winner_side=None,
        is_draw=False,
        status="completed" if finalize else "live",
        participant_results=normalized,
    )


def _evaluate_distance_desc(
    payload: dict[str, Any],
    rules: dict[str, Any],
    finalize: bool,
) -> EvaluatedScore:
    raw_entries = payload.get("entries") or []
    if not raw_entries:
        raise ScoreValidationError("At least one field event participant entry is required.")

    medal_points = [float(p) for p in rules.get("medal_points", [10, 8, 6, 5, 4, 3, 2, 1])]
    normalized: list[dict[str, Any]] = []

    for idx, entry in enumerate(raw_entries, start=1):
        status = str(entry.get("status") or "finished").lower()
        attempts = entry.get("attempts")
        best_dist: Optional[float] = None
        clean_attempts: list[Optional[float]] = []

        if attempts is not None:
            for att in attempts:
                if att is None or att == "":
                    clean_attempts.append(None)
                else:
                    val = float(att)
                    if val < 0:
                        raise ScoreValidationError("Distance attempts cannot be negative.")
                    clean_attempts.append(round(val, 3))
            valid_marks = [a for a in clean_attempts if a is not None and a > 0]
            if valid_marks:
                best_dist = max(valid_marks)
        elif entry.get("distance_meters") is not None:
            val = float(entry["distance_meters"])
            if val < 0:
                raise ScoreValidationError("Distance cannot be negative.")
            best_dist = round(val, 3)

        if status == "finished":
            if best_dist is None:
                if finalize:
                    raise ScoreValidationError(
                        f"Participant {entry.get('name', idx)} requires a valid mark or DNS/DNF/DQ status."
                    )
                status = "registered"
                display = "PENDING"
            else:
                display = f"{best_dist:.2f}m"
        else:
            display = status.upper()

        normalized.append(
            {
                "participant_id": str(entry["participant_id"]) if entry.get("participant_id") else None,
                "team_id": str(entry["team_id"]) if entry.get("team_id") else None,
                "athlete_id": str(entry["athlete_id"]) if entry.get("athlete_id") else None,
                "name": entry.get("name"),
                "lane": int(entry.get("lane") or idx),
                "attempts": clean_attempts,
                "distance_meters": best_dist,
                "result_value": best_dist,
                "result_display": display,
                "status": status,
                "placement": None,
                "points_awarded": 0.0,
            }
        )

    _assign_competition_ranks(normalized, metric_key="distance_meters", descending=True, medal_points=medal_points)

    first_place = next((e for e in normalized if e.get("placement") == 1), None)
    details = {
        "scoring_type": "distance_desc",
        "unit": rules.get("unit", "meters"),
        "entries": normalized,
        "winner_name": first_place.get("name") if first_place else None,
        "notes": payload.get("notes"),
    }
    return EvaluatedScore(
        score_details=details,
        winner_side=None,
        is_draw=False,
        status="completed" if finalize else "live",
        participant_results=normalized,
    )


def _evaluate_match_points(
    payload: dict[str, Any],
    rules: dict[str, Any],
    finalize: bool,
) -> EvaluatedScore:
    fmt = rules.get("format", "chess")

    # Sub-mode A: Esports Bo3 / Bo5 map series
    if fmt == "series_maps" or payload.get("maps") is not None or (
        payload.get("a_maps_won") is not None and payload.get("b_maps_won") is not None
    ):
        raw_maps = payload.get("maps") or []
        best_of = int(rules.get("best_of", 3))
        needed_to_win = (best_of // 2) + 1
        forfeit_winner = payload.get("forfeit_winner_side")

        if raw_maps:
            a_wins = 0
            b_wins = 0
            clean_maps = []
            for idx, m in enumerate(raw_maps, start=1):
                a_m = int(m.get("a", 0))
                b_m = int(m.get("b", 0))
                if a_m < 0 or b_m < 0:
                    raise ScoreValidationError("Map scores cannot be negative.")
                if finalize and not forfeit_winner and a_m == b_m:
                    raise ScoreValidationError(f"Map {idx} cannot end in a tie.")
                if a_m > b_m:
                    a_wins += 1
                elif b_m > a_m:
                    b_wins += 1
                clean_maps.append(
                    {
                        "map_number": int(m.get("map_number", idx)),
                        "a": a_m,
                        "b": b_m,
                        "duration": m.get("duration"),
                        "notes": m.get("notes"),
                    }
                )
        else:
            a_wins = int(payload.get("a_maps_won") or 0)
            b_wins = int(payload.get("b_maps_won") or 0)
            clean_maps = []

        winner_side: Optional[str] = None
        is_draw = False
        a_pts = 0.0
        b_pts = 0.0

        if finalize:
            win_pts = float(rules.get("win_points", 3))
            loss_pts = float(rules.get("loss_points", 0))
            draw_pts = float(rules.get("draw_points", 1))
            if forfeit_winner in ("team_a", "team_b"):
                winner_side = forfeit_winner
            else:
                if max(a_wins, b_wins) < needed_to_win and not rules.get("allow_draw", False):
                    raise ScoreValidationError(
                        f"Best-of-{best_of} series requires {needed_to_win} map wins to finalize (got {a_wins}-{b_wins})."
                    )
                if a_wins > b_wins:
                    winner_side = "team_a"
                elif b_wins > a_wins:
                    winner_side = "team_b"
                elif rules.get("allow_draw", False):
                    winner_side = "draw"
                    is_draw = True
                else:
                    raise ScoreValidationError("Series cannot end in a tie.")

            if winner_side == "team_a":
                a_pts, b_pts = win_pts, loss_pts
            elif winner_side == "team_b":
                a_pts, b_pts = loss_pts, win_pts
            elif winner_side == "draw":
                a_pts, b_pts = draw_pts, draw_pts

        details = {
            "scoring_type": "match_points",
            "format": "series_maps",
            "maps": clean_maps,
            "a_maps_won": a_wins,
            "b_maps_won": b_wins,
            "a_points": a_pts,
            "b_points": b_pts,
            "winner_side": winner_side,
            "forfeit_winner_side": forfeit_winner,
            "notes": payload.get("notes"),
        }
        return EvaluatedScore(
            score_details=details,
            winner_side=winner_side,
            is_draw=is_draw,
            status="completed" if finalize else "live",
            participant_results=[],
        )

    # Sub-mode B: Chess (1 / 0.5 / 0) or direct match points
    result_str = (payload.get("result") or "").strip()
    a_pts = payload.get("a_points")
    b_pts = payload.get("b_points")

    chess_map = {
        "1-0": (1.0, 0.0, "team_a", False),
        "0-1": (0.0, 1.0, "team_b", False),
        "0.5-0.5": (0.5, 0.5, "draw", True),
        "1/2-1/2": (0.5, 0.5, "draw", True),
    }

    if result_str:
        if result_str not in chess_map:
            raise ScoreValidationError("Chess/match result must be '1-0', '0-1', or '0.5-0.5'.")
        a_val, b_val, win_side, is_draw = chess_map[result_str]
        normalized_result = "0.5-0.5" if is_draw else result_str
    elif a_pts is not None and b_pts is not None:
        a_val = float(a_pts)
        b_val = float(b_pts)
        if a_val not in (0.0, 0.5, 1.0) or b_val not in (0.0, 0.5, 1.0) or abs((a_val + b_val) - 1.0) > 1e-6:
            raise ScoreValidationError("Match points must be (1, 0), (0, 1), or (0.5, 0.5).")
        if a_val > b_val:
            win_side, is_draw, normalized_result = "team_a", False, "1-0"
        elif b_val > a_val:
            win_side, is_draw, normalized_result = "team_b", False, "0-1"
        else:
            win_side, is_draw, normalized_result = "draw", True, "0.5-0.5"
    else:
        if finalize:
            raise ScoreValidationError("Select a match outcome ('1-0', '0.5-0.5', or '0-1') before finalizing.")
        a_val, b_val, win_side, is_draw, normalized_result = 0.0, 0.0, None, False, "pending"

    details = {
        "scoring_type": "match_points",
        "format": "chess",
        "result": normalized_result,
        "a_points": a_val,
        "b_points": b_val,
        "winner_side": win_side if finalize else None,
        "notes": payload.get("notes"),
    }
    return EvaluatedScore(
        score_details=details,
        winner_side=win_side if finalize else None,
        is_draw=is_draw if finalize else False,
        status="completed" if finalize else "live",
        participant_results=[],
    )


def _evaluate_judged_score(
    payload: dict[str, Any],
    rules: dict[str, Any],
    finalize: bool,
) -> EvaluatedScore:
    raw_entries = payload.get("entries") or []
    medal_points = [float(p) for p in rules.get("medal_points", [10, 8, 6, 5, 4, 3, 2, 1])]
    max_per_criterion = float(rules.get("max_score", 100))

    # Support either multi-entrant competition OR 2-competitor head-to-head judged match
    if not raw_entries and (payload.get("team_a_total") is not None or payload.get("a_points") is not None):
        a_score = float(payload.get("a_points") if payload.get("a_points") is not None else payload.get("team_a_total", 0))
        b_score = float(payload.get("b_points") if payload.get("b_points") is not None else payload.get("team_b_total", 0))
        if a_score < 0 or b_score < 0:
            raise ScoreValidationError("Judged scores cannot be negative.")
        winner_side: Optional[str] = None
        if finalize:
            if a_score > b_score:
                winner_side = "team_a"
            elif b_score > a_score:
                winner_side = "team_b"
            else:
                raise ScoreValidationError("Judged scores cannot tie without a tiebreaker.")
        return EvaluatedScore(
            score_details={
                "scoring_type": "judged_score",
                "a_score": round(a_score, 3),
                "b_score": round(b_score, 3),
                "winner_side": winner_side,
                "notes": payload.get("notes"),
            },
            winner_side=winner_side,
            is_draw=False,
            status="completed" if finalize else "live",
            participant_results=[],
        )

    if not raw_entries:
        raise ScoreValidationError("At least one judged competitor entry is required.")

    normalized: list[dict[str, Any]] = []
    for idx, entry in enumerate(raw_entries, start=1):
        status = str(entry.get("status") or "finished").lower()
        deductions = float(entry.get("deductions") or 0.0)
        if deductions < 0:
            raise ScoreValidationError("Deductions cannot be negative.")

        criteria = entry.get("criteria_scores")
        judge_scores = entry.get("judge_scores")
        raw_score = entry.get("raw_score")

        gross: Optional[float] = None
        clean_criteria: dict[str, float] = {}
        clean_judges: list[float] = []

        if criteria:
            for k, v in criteria.items():
                val = float(v)
                if val < 0 or val > max_per_criterion:
                    raise ScoreValidationError(
                        f"Criterion '{k}' score ({val}) must be between 0 and {max_per_criterion}."
                    )
                clean_criteria[str(k)] = round(val, 3)
            gross = sum(clean_criteria.values())
        elif judge_scores:
            clean_judges = [float(s) for s in judge_scores]
            if any(s < 0 for s in clean_judges):
                raise ScoreValidationError("Judge scores cannot be negative.")
            gross = sum(clean_judges) / len(clean_judges)
        elif raw_score is not None:
            gross = float(raw_score)
            if gross < 0:
                raise ScoreValidationError("Score cannot be negative.")

        net_score: Optional[float] = None
        if status == "finished":
            if gross is None:
                if finalize:
                    raise ScoreValidationError(
                        f"Entry {entry.get('name', idx)} requires judge/criteria scores before finalizing."
                    )
                status = "registered"
                display = "PENDING"
            else:
                net_score = round(max(0.0, gross - deductions), 3)
                display = f"{net_score:.2f} pts"
        else:
            display = status.upper()

        normalized.append(
            {
                "participant_id": str(entry["participant_id"]) if entry.get("participant_id") else None,
                "team_id": str(entry["team_id"]) if entry.get("team_id") else None,
                "athlete_id": str(entry["athlete_id"]) if entry.get("athlete_id") else None,
                "name": entry.get("name"),
                "lane": int(entry.get("lane") or idx),
                "criteria_scores": clean_criteria,
                "judge_scores": clean_judges,
                "deductions": round(deductions, 3),
                "net_score": net_score,
                "result_value": net_score,
                "result_display": display,
                "status": status,
                "placement": None,
                "points_awarded": 0.0,
            }
        )

    _assign_competition_ranks(normalized, metric_key="net_score", descending=True, medal_points=medal_points)
    first_place = next((e for e in normalized if e.get("placement") == 1), None)

    return EvaluatedScore(
        score_details={
            "scoring_type": "judged_score",
            "entries": normalized,
            "winner_name": first_place.get("name") if first_place else None,
            "notes": payload.get("notes"),
        },
        winner_side=None,
        is_draw=False,
        status="completed" if finalize else "live",
        participant_results=normalized,
    )


def evaluate_match_score(
    scoring_type: str,
    rules_config: Optional[dict[str, Any]],
    payload: dict[str, Any],
    finalize: bool = False,
) -> EvaluatedScore:
    """Validate and compute match results dynamically for any universal sport category."""
    rules = rules_config or {}
    dispatch = {
        "points": _evaluate_points,
        "sets": _evaluate_sets,
        "rounds": _evaluate_rounds,
        "time_asc": _evaluate_time_asc,
        "distance_desc": _evaluate_distance_desc,
        "match_points": _evaluate_match_points,
        "judged_score": _evaluate_judged_score,
    }
    evaluator = dispatch.get(scoring_type)
    if evaluator is None:
        raise ScoreValidationError(f"Unsupported scoring_type '{scoring_type}'.")
    return evaluator(payload, rules, finalize)


# ----------------------------------------------------------------------------
# Automated Standings & Medal/Race Leaderboard Calculator
# ----------------------------------------------------------------------------
def calculate_standings(
    sport: dict[str, Any],
    teams: list[dict[str, Any]],
    matches: list[dict[str, Any]],
    participants: Optional[list[dict[str, Any]]] = None,
    athletes_by_id: Optional[dict[str, dict[str, Any]]] = None,
) -> dict[str, Any]:
    """Calculate standings or race/judged medal leaderboards dynamically from completed matches."""
    scoring_type = sport.get("scoring_type", "points")
    rules = sport.get("rules_config") or {}
    teams_by_id = {str(t["id"]): t for t in teams}
    athletes_map = athletes_by_id or {}

    # Timed, measured, or multi-entrant judged sports -> Athlete/Team Medal & Mark Leaderboard
    if scoring_type in ("time_asc", "distance_desc", "judged_score"):
        board: dict[str, dict[str, Any]] = {}
        completed_match_ids = {str(m["id"]) for m in matches if m.get("status") == "completed"}

        # Pre-index participant display names from score_details.entries
        names_by_match_key: dict[tuple[str, str], str] = {}
        for m in matches:
            m_id = str(m["id"])
            for entry in (m.get("score_details") or {}).get("entries", []):
                key_id = str(entry.get("athlete_id") or entry.get("team_id") or "")
                if key_id and entry.get("name"):
                    names_by_match_key[(m_id, key_id)] = str(entry["name"])

        # First collect from match_participants rows if present
        seen_keys: set[tuple[str, str]] = set()
        for mp in (participants or []):
            m_id = str(mp.get("match_id", ""))
            if m_id not in completed_match_ids:
                continue
            key_id = str(mp.get("athlete_id") or mp.get("team_id") or "")
            if not key_id:
                continue
            seen_keys.add((m_id, key_id))
            mp_with_name = dict(mp)
            if not mp_with_name.get("name") and (m_id, key_id) in names_by_match_key:
                mp_with_name["name"] = names_by_match_key[(m_id, key_id)]
            _accumulate_leaderboard_entry(board, key_id, mp_with_name, teams_by_id, athletes_map, scoring_type)

        # Fallback: also inspect score_details.entries for matches without normalized rows
        for m in matches:
            if m.get("status") != "completed":
                continue
            m_id = str(m["id"])
            for entry in (m.get("score_details") or {}).get("entries", []):
                key_id = str(entry.get("athlete_id") or entry.get("team_id") or entry.get("name") or "")
                if not key_id or (m_id, key_id) in seen_keys:
                    continue
                _accumulate_leaderboard_entry(board, key_id, entry, teams_by_id, athletes_map, scoring_type)

        rows = list(board.values())
        if scoring_type == "time_asc":
            rows.sort(
                key=lambda r: (
                    -r["gold"],
                    -r["silver"],
                    -r["bronze"],
                    -r["total_points"],
                    r["best_mark"] if r["best_mark"] is not None else float("inf"),
                )
            )
        else:
            rows.sort(
                key=lambda r: (
                    -r["gold"],
                    -r["silver"],
                    -r["bronze"],
                    -r["total_points"],
                    -(r["best_mark"] if r["best_mark"] is not None else float("-inf")),
                )
            )

        for rank, row in enumerate(rows, start=1):
            row["rank"] = rank

        return {
            "mode": "leaderboard",
            "scoring_type": scoring_type,
            "sport_name": sport.get("name"),
            "rows": rows,
        }

    # Head-to-head standings (points, sets, rounds, match_points)
    win_pts = float(rules.get("win_points", 2 if scoring_type in ("points", "rounds") else 3))
    draw_pts = float(rules.get("draw_points", 1 if rules.get("allow_draw") else 0))
    loss_pts = float(rules.get("loss_points", 0))
    if rules.get("format") == "chess":
        win_pts, draw_pts, loss_pts = 1.0, 0.5, 0.0

    table: dict[str, dict[str, Any]] = {}
    for t in teams:
        tid = str(t["id"])
        table[tid] = {
            "team_id": tid,
            "team_name": t["name"],
            "short_code": t.get("short_code") or re.sub(r"[^A-Z0-9]", "", t["name"].upper())[:4],
            "division": t.get("division", "Open"),
            "played": 0,
            "wins": 0,
            "draws": 0,
            "losses": 0,
            "points_for": 0.0,
            "points_against": 0.0,
            "diff": 0.0,
            "standings_points": 0.0,
        }

    for m in matches:
        if m.get("status") != "completed":
            continue
        ta = str(m.get("team_a_id") or "")
        tb = str(m.get("team_b_id") or "")
        if not ta or not tb or ta not in table or tb not in table:
            continue

        sd = m.get("score_details") or {}
        if sd.get("bye"):
            continue

        pf_a, pf_b = _extract_match_for_against(scoring_type, sd)
        table[ta]["played"] += 1
        table[tb]["played"] += 1
        table[ta]["points_for"] += pf_a
        table[ta]["points_against"] += pf_b
        table[tb]["points_for"] += pf_b
        table[tb]["points_against"] += pf_a

        winner_id = str(m.get("winner_team_id") or "")
        if m.get("is_draw"):
            table[ta]["draws"] += 1
            table[tb]["draws"] += 1
            table[ta]["standings_points"] += draw_pts
            table[tb]["standings_points"] += draw_pts
        elif winner_id == ta:
            table[ta]["wins"] += 1
            table[tb]["losses"] += 1
            table[ta]["standings_points"] += win_pts
            table[tb]["standings_points"] += loss_pts
        elif winner_id == tb:
            table[tb]["wins"] += 1
            table[ta]["losses"] += 1
            table[tb]["standings_points"] += win_pts
            table[ta]["standings_points"] += loss_pts

    rows = list(table.values())
    for row in rows:
        row["points_for"] = round(row["points_for"], 2)
        row["points_against"] = round(row["points_against"], 2)
        row["diff"] = round(row["points_for"] - row["points_against"], 2)
        row["standings_points"] = round(row["standings_points"], 2)

    rows.sort(
        key=lambda r: (
            -r["standings_points"],
            -r["diff"],
            -r["points_for"],
            -r["wins"],
            r["team_name"].lower(),
        )
    )
    for rank, row in enumerate(rows, start=1):
        row["rank"] = rank

    return {
        "mode": "standings",
        "scoring_type": scoring_type,
        "sport_name": sport.get("name"),
        "rows": rows,
    }


def _extract_match_for_against(scoring_type: str, sd: dict[str, Any]) -> tuple[float, float]:
    if scoring_type == "points":
        return float(sd.get("team_a_total", 0)), float(sd.get("team_b_total", 0))
    if scoring_type == "sets":
        return float(sd.get("sets_won_a", 0)), float(sd.get("sets_won_b", 0))
    if scoring_type == "rounds":
        return float(sd.get("total_a", 0)), float(sd.get("total_b", 0))
    if scoring_type == "match_points":
        if sd.get("format") == "series_maps":
            return float(sd.get("a_maps_won", 0)), float(sd.get("b_maps_won", 0))
        return float(sd.get("a_points", 0)), float(sd.get("b_points", 0))
    return 0.0, 0.0


def _accumulate_leaderboard_entry(
    board: dict[str, dict[str, Any]],
    key_id: str,
    entry: dict[str, Any],
    teams_by_id: dict[str, dict[str, Any]],
    athletes_map: dict[str, dict[str, Any]],
    scoring_type: str,
) -> None:
    if key_id not in board:
        athlete_info = athletes_map.get(str(entry.get("athlete_id") or ""))
        team_info = teams_by_id.get(str(entry.get("team_id") or ""))
        display_name = (
            entry.get("name")
            or (athlete_info["full_name"] if athlete_info else None)
            or (team_info["name"] if team_info else None)
            or key_id
        )
        board[key_id] = {
            "competitor_id": key_id,
            "name": display_name,
            "events_competed": 0,
            "gold": 0,
            "silver": 0,
            "bronze": 0,
            "best_mark": None,
            "best_display": "-",
            "total_points": 0.0,
        }

    row = board[key_id]
    row["events_competed"] += 1
    row["total_points"] = round(row["total_points"] + float(entry.get("points_awarded") or 0.0), 2)

    place = entry.get("placement")
    if place == 1:
        row["gold"] += 1
    elif place == 2:
        row["silver"] += 1
    elif place == 3:
        row["bronze"] += 1

    val = entry.get("result_value")
    if val is None:
        val = entry.get("time_seconds") or entry.get("distance_meters") or entry.get("net_score")
    if val is not None:
        val_f = float(val)
        is_better = (
            row["best_mark"] is None
            or (scoring_type == "time_asc" and val_f < row["best_mark"])
            or (scoring_type != "time_asc" and val_f > row["best_mark"])
        )
        if is_better:
            row["best_mark"] = val_f
            row["best_display"] = entry.get("result_display") or str(val_f)
