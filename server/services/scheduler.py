"""Scheduling conflict checker and fixture/bracket/heat generators."""

from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone
from typing import Any, Optional
from uuid import uuid4


class SchedulingConflictError(ValueError):
    """Raised when a match schedule collides with an existing venue or competitor booking."""

    def __init__(self, message: str, conflicts: list[dict[str, Any]]):
        super().__init__(message)
        self.conflicts = conflicts


def parse_iso_datetime(value: Any) -> datetime:
    """Parse ISO-8601 datetime strings or datetime objects into timezone-aware UTC datetimes."""
    if isinstance(value, datetime):
        dt = value
    elif isinstance(value, str):
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    else:
        raise ValueError(f"Unsupported datetime value: {value!r}")

    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def check_schedule_conflicts(
    existing_matches: list[dict[str, Any]],
    venue_id: Optional[str],
    scheduled_start: datetime,
    scheduled_end: datetime,
    team_ids: Optional[list[str]] = None,
    athlete_ids: Optional[list[str]] = None,
    exclude_match_id: Optional[str] = None,
    participants_by_match: Optional[dict[str, list[dict[str, Any]]]] = None,
) -> list[dict[str, Any]]:
    """Detect venue and competitor double-bookings over [scheduled_start, scheduled_end)."""
    start_utc = parse_iso_datetime(scheduled_start)
    end_utc = parse_iso_datetime(scheduled_end)
    if end_utc <= start_utc:
        raise ValueError("scheduled_end must be after scheduled_start")

    target_teams = {str(t) for t in (team_ids or []) if t}
    target_athletes = {str(a) for a in (athlete_ids or []) if a}
    venue_str = str(venue_id) if venue_id else None
    exclude_str = str(exclude_match_id) if exclude_match_id else None
    mp_lookup = participants_by_match or {}

    conflicts: list[dict[str, Any]] = []
    for m in existing_matches:
        m_id = str(m["id"])
        if exclude_str and m_id == exclude_str:
            continue
        if m.get("status") in ("cancelled", "postponed"):
            continue

        ex_start = parse_iso_datetime(m["scheduled_start"])
        ex_end = parse_iso_datetime(m["scheduled_end"])
        if not (ex_start < end_utc and ex_end > start_utc):
            continue

        reasons: list[str] = []
        if venue_str and m.get("venue_id") and str(m["venue_id"]) == venue_str:
            reasons.append("venue_double_booking")

        existing_teams = {str(m.get("team_a_id") or ""), str(m.get("team_b_id") or "")} - {""}
        existing_athletes: set[str] = set()
        for mp in mp_lookup.get(m_id, []):
            if mp.get("team_id"):
                existing_teams.add(str(mp["team_id"]))
            if mp.get("athlete_id"):
                existing_athletes.add(str(mp["athlete_id"]))

        overlap_teams = sorted(target_teams & existing_teams)
        if overlap_teams:
            reasons.append("team_double_booking")

        overlap_athletes = sorted(target_athletes & existing_athletes)
        if overlap_athletes:
            reasons.append("athlete_double_booking")

        if reasons:
            conflicts.append(
                {
                    "conflicting_match_id": m_id,
                    "reasons": reasons,
                    "venue_id": m.get("venue_id"),
                    "overlapping_team_ids": overlap_teams,
                    "overlapping_athlete_ids": overlap_athletes,
                    "scheduled_start": ex_start.isoformat(),
                    "scheduled_end": ex_end.isoformat(),
                }
            )

    return conflicts


def _find_next_available_slot(
    existing_matches: list[dict[str, Any]],
    venue_ids: list[str],
    candidate_start: datetime,
    duration_minutes: int,
    step_minutes: int,
    team_ids: list[str],
    athlete_ids: Optional[list[str]] = None,
    participants_by_match: Optional[dict[str, list[dict[str, Any]]]] = None,
    preferred_venue_idx: int = 0,
) -> tuple[Optional[str], datetime, datetime]:
    """Find the earliest conflict-free (venue_id, start, end) slot across candidate venues (or TBD)."""
    slot_start = parse_iso_datetime(candidate_start)
    duration = timedelta(minutes=duration_minutes)
    step = timedelta(minutes=max(step_minutes, 5))
    candidates: list[Optional[str]] = [str(v) for v in venue_ids if v] or [None]

    for _ in range(500):
        slot_end = slot_start + duration
        for offset in range(len(candidates)):
            venue_id = candidates[(preferred_venue_idx + offset) % len(candidates)]
            conflicts = check_schedule_conflicts(
                existing_matches=existing_matches,
                venue_id=venue_id,
                scheduled_start=slot_start,
                scheduled_end=slot_end,
                team_ids=team_ids,
                athlete_ids=athlete_ids,
                participants_by_match=participants_by_match,
            )
            if not conflicts:
                return venue_id, slot_start, slot_end
        slot_start += step

    raise ValueError("Unable to find a conflict-free time slot within 500 scheduling steps.")


def generate_round_robin_matches(
    tournament_id: str,
    sport_id: str,
    division: str,
    team_ids: list[str],
    venue_ids: list[str],
    start_time: datetime,
    match_duration_minutes: int = 60,
    buffer_minutes: int = 15,
    double_round_robin: bool = False,
    existing_matches: Optional[list[dict[str, Any]]] = None,
) -> list[dict[str, Any]]:
    """Generate a Berger-table round-robin schedule with conflict-free venue & team slots."""
    unique_teams = list(dict.fromkeys(str(t) for t in team_ids))
    if len(unique_teams) < 2:
        raise ValueError("Round-robin requires at least 2 distinct teams.")
    safe_venues = [str(v) for v in (venue_ids or []) if v]

    pool: list[Optional[str]] = list(unique_teams)
    if len(pool) % 2 == 1:
        pool.append(None)  # BYE slot

    n = len(pool)
    rounds_per_cycle = n - 1
    half = n // 2
    pairings_by_round: list[list[tuple[str, str]]] = []

    rotating = list(pool)
    for r in range(rounds_per_cycle):
        round_pairs: list[tuple[str, str]] = []
        for i in range(half):
            t1 = rotating[i]
            t2 = rotating[n - 1 - i]
            if t1 is not None and t2 is not None:
                if r % 2 == 1 and i == 0:
                    round_pairs.append((t2, t1))
                else:
                    round_pairs.append((t1, t2))
        pairings_by_round.append(round_pairs)
        rotating = [rotating[0]] + [rotating[-1]] + rotating[1:-1]

    if double_round_robin:
        second_leg = [[(b, a) for (a, b) in rnd] for rnd in pairings_by_round]
        pairings_by_round.extend(second_leg)

    known_matches = list(existing_matches or [])
    generated: list[dict[str, Any]] = []
    step_minutes = match_duration_minutes + buffer_minutes
    round_cursor = parse_iso_datetime(start_time)

    for round_idx, round_pairs in enumerate(pairings_by_round, start=1):
        latest_round_end = round_cursor
        for match_idx, (team_a, team_b) in enumerate(round_pairs, start=1):
            venue_id, s_start, s_end = _find_next_available_slot(
                existing_matches=known_matches,
                venue_ids=safe_venues,
                candidate_start=round_cursor,
                duration_minutes=match_duration_minutes,
                step_minutes=step_minutes,
                team_ids=[team_a, team_b],
                preferred_venue_idx=match_idx - 1,
            )
            row = {
                "id": str(uuid4()),
                "tournament_id": str(tournament_id),
                "sport_id": str(sport_id),
                "venue_id": venue_id,
                "division": division,
                "match_format": "round_robin",
                "round_number": round_idx,
                "match_number": match_idx,
                "bracket_slot": f"R{round_idx}-M{match_idx}",
                "team_a_id": team_a,
                "team_b_id": team_b,
                "winner_team_id": None,
                "is_draw": False,
                "scheduled_start": s_start.isoformat(),
                "scheduled_end": s_end.isoformat(),
                "status": "scheduled",
                "score_details": {},
            }
            generated.append(row)
            known_matches.append(row)
            if s_end > latest_round_end:
                latest_round_end = s_end

        round_cursor = latest_round_end + timedelta(minutes=buffer_minutes)

    return generated


def _standard_bracket_seeds(bracket_size: int) -> list[int]:
    """Return 1-based seed ordering so top seeds meet as late as possible (e.g. [1,8,4,5,2,7,3,6])."""
    seeds = [1, 2]
    while len(seeds) < bracket_size:
        next_size = len(seeds) * 2
        expanded: list[int] = []
        for s in seeds:
            expanded.append(s)
            expanded.append(next_size + 1 - s)
        seeds = expanded
    return seeds


def _round_label(round_num: int, total_rounds: int) -> str:
    remaining = total_rounds - round_num
    if remaining == 0:
        return "FINAL"
    if remaining == 1:
        return "SF"
    if remaining == 2:
        return "QF"
    if remaining == 3:
        return "R16"
    return f"R{round_num}"


def generate_single_elimination_matches(
    tournament_id: str,
    sport_id: str,
    division: str,
    team_ids: list[str],
    venue_ids: list[str],
    start_time: datetime,
    match_duration_minutes: int = 60,
    buffer_minutes: int = 15,
    existing_matches: Optional[list[dict[str, Any]]] = None,
) -> list[dict[str, Any]]:
    """Generate a single-elimination bracket tree with BYE auto-advancement and next_match links."""
    unique_teams = list(dict.fromkeys(str(t) for t in team_ids))
    if len(unique_teams) < 2:
        raise ValueError("Single elimination requires at least 2 distinct teams.")
    safe_venues = [str(v) for v in (venue_ids or []) if v]

    bracket_size = 1 << (len(unique_teams) - 1).bit_length()
    total_rounds = int(math.log2(bracket_size))
    seed_order = _standard_bracket_seeds(bracket_size)

    seeded_slots: list[Optional[str]] = [
        unique_teams[seed - 1] if seed <= len(unique_teams) else None for seed in seed_order
    ]

    # Allocate all match UUIDs per round so next_match_id links can be set upfront
    round_match_ids: list[list[str]] = []
    for r in range(1, total_rounds + 1):
        count = bracket_size // (2**r)
        round_match_ids.append([str(uuid4()) for _ in range(count)])

    known_matches = list(existing_matches or [])
    generated: list[dict[str, Any]] = []
    step_minutes = match_duration_minutes + buffer_minutes
    round_cursor = parse_iso_datetime(start_time)

    # Pre-create skeleton matrix for all rounds
    matches_by_round: list[list[dict[str, Any]]] = []
    for r_idx in range(total_rounds):
        round_num = r_idx + 1
        label = _round_label(round_num, total_rounds)
        count = len(round_match_ids[r_idx])
        round_rows: list[dict[str, Any]] = []
        for m_idx in range(count):
            next_id = round_match_ids[r_idx + 1][m_idx // 2] if r_idx + 1 < total_rounds else None
            next_slot = ("team_a" if m_idx % 2 == 0 else "team_b") if next_id else None
            round_rows.append(
                {
                    "id": round_match_ids[r_idx][m_idx],
                    "tournament_id": str(tournament_id),
                    "sport_id": str(sport_id),
                    "venue_id": safe_venues[0] if safe_venues else None,
                    "division": division,
                    "match_format": "single_elimination",
                    "round_number": round_num,
                    "match_number": m_idx + 1,
                    "bracket_slot": label if count == 1 else f"{label}-{m_idx + 1}",
                    "next_match_id": next_id,
                    "next_match_slot": next_slot,
                    "team_a_id": None,
                    "team_b_id": None,
                    "winner_team_id": None,
                    "is_draw": False,
                    "scheduled_start": round_cursor.isoformat(),
                    "scheduled_end": (round_cursor + timedelta(minutes=match_duration_minutes)).isoformat(),
                    "status": "scheduled",
                    "score_details": {},
                }
            )
        matches_by_round.append(round_rows)

    # Populate Round 1 teams and process BYEs
    for m_idx, row in enumerate(matches_by_round[0]):
        team_a = seeded_slots[m_idx * 2]
        team_b = seeded_slots[m_idx * 2 + 1]
        row["team_a_id"] = team_a
        row["team_b_id"] = team_b

        if bool(team_a) != bool(team_b):
            advancing_team = team_a or team_b
            winning_side = "team_a" if team_a else "team_b"
            row["winner_team_id"] = advancing_team
            row["status"] = "completed"
            row["score_details"] = {"bye": True, "winner_side": winning_side}
            if total_rounds > 1 and row["next_match_slot"]:
                next_row = matches_by_round[1][m_idx // 2]
                next_row[f"{row['next_match_slot']}_id"] = advancing_team

    # Schedule non-BYE matches round-by-round without conflicts
    for r_idx, round_rows in enumerate(matches_by_round):
        latest_round_end = round_cursor
        for m_idx, row in enumerate(round_rows):
            if row["status"] == "completed" and row["score_details"].get("bye"):
                row["scheduled_start"] = round_cursor.isoformat()
                row["scheduled_end"] = (round_cursor + timedelta(minutes=15)).isoformat()
                generated.append(row)
                continue

            teams_in_match = [t for t in (row["team_a_id"], row["team_b_id"]) if t]
            venue_id, s_start, s_end = _find_next_available_slot(
                existing_matches=known_matches,
                venue_ids=safe_venues,
                candidate_start=round_cursor,
                duration_minutes=match_duration_minutes,
                step_minutes=step_minutes,
                team_ids=teams_in_match,
                preferred_venue_idx=m_idx,
            )
            row["venue_id"] = venue_id
            row["scheduled_start"] = s_start.isoformat()
            row["scheduled_end"] = s_end.isoformat()
            generated.append(row)
            known_matches.append(row)
            if s_end > latest_round_end:
                latest_round_end = s_end

        round_cursor = latest_round_end + timedelta(minutes=buffer_minutes)

    return generated


def generate_heat_matches(
    tournament_id: str,
    sport_id: str,
    division: str,
    venue_id: Optional[str],
    start_time: datetime,
    heat_duration_minutes: int = 30,
    buffer_minutes: int = 10,
    lanes_per_heat: int = 8,
    athlete_ids: Optional[list[str]] = None,
    team_ids: Optional[list[str]] = None,
    existing_matches: Optional[list[dict[str, Any]]] = None,
    existing_participants_by_match: Optional[dict[str, list[dict[str, Any]]]] = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Generate balanced multi-lane/heat matches and corresponding match_participants rows."""
    entrants: list[dict[str, Optional[str]]] = []
    for aid in dict.fromkeys(str(a) for a in (athlete_ids or [])):
        entrants.append({"athlete_id": aid, "team_id": None})
    for tid in dict.fromkeys(str(t) for t in (team_ids or [])):
        entrants.append({"athlete_id": None, "team_id": tid})

    if len(entrants) < 2:
        raise ValueError("Heat generation requires at least 2 participants.")

    num_heats = math.ceil(len(entrants) / lanes_per_heat)
    base_size, extra = divmod(len(entrants), num_heats)

    known_matches = list(existing_matches or [])
    known_mp = dict(existing_participants_by_match or {})
    matches_out: list[dict[str, Any]] = []
    participants_out: list[dict[str, Any]] = []

    cursor = parse_iso_datetime(start_time)
    step_minutes = heat_duration_minutes + buffer_minutes
    offset = 0

    for heat_idx in range(1, num_heats + 1):
        heat_size = base_size + (1 if heat_idx <= extra else 0)
        heat_entrants = entrants[offset : offset + heat_size]
        offset += heat_size

        h_teams = [e["team_id"] for e in heat_entrants if e["team_id"]]
        h_athletes = [e["athlete_id"] for e in heat_entrants if e["athlete_id"]]

        chosen_venue, s_start, s_end = _find_next_available_slot(
            existing_matches=known_matches,
            venue_ids=[str(venue_id)] if venue_id else [],
            candidate_start=cursor,
            duration_minutes=heat_duration_minutes,
            step_minutes=step_minutes,
            team_ids=h_teams,
            athlete_ids=h_athletes,
            participants_by_match=known_mp,
        )

        match_id = str(uuid4())
        match_row = {
            "id": match_id,
            "tournament_id": str(tournament_id),
            "sport_id": str(sport_id),
            "venue_id": chosen_venue,
            "division": division,
            "match_format": "heat_race",
            "round_number": 1,
            "match_number": heat_idx,
            "bracket_slot": f"Heat {heat_idx}",
            "team_a_id": None,
            "team_b_id": None,
            "winner_team_id": None,
            "is_draw": False,
            "scheduled_start": s_start.isoformat(),
            "scheduled_end": s_end.isoformat(),
            "status": "scheduled",
            "score_details": {"entries": []},
        }
        matches_out.append(match_row)
        known_matches.append(match_row)

        heat_mps = []
        for lane_num, entrant in enumerate(heat_entrants, start=1):
            mp_row = {
                "id": str(uuid4()),
                "match_id": match_id,
                "team_id": entrant["team_id"],
                "athlete_id": entrant["athlete_id"],
                "lane_or_order": lane_num,
                "status": "registered",
                "points_awarded": 0,
            }
            participants_out.append(mp_row)
            heat_mps.append(mp_row)
        known_mp[match_id] = heat_mps

        cursor = s_end + timedelta(minutes=buffer_minutes)

    return matches_out, participants_out
