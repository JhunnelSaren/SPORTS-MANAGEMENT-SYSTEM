"""Comprehensive unit and API integration tests for the Sports Management System."""

from __future__ import annotations

import copy
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

_ROOT_DIR = Path(__file__).resolve().parent.parent.parent
if str(_ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(_ROOT_DIR))

from server.main import AuthUser, app, get_current_user, get_db, get_optional_user
from server.services.scheduler import (
    check_schedule_conflicts,
    generate_heat_matches,
    generate_round_robin_matches,
    generate_single_elimination_matches,
)
from server.services.scoring_engine import (
    ScoreValidationError,
    calculate_standings,
    evaluate_match_score,
)


# ----------------------------------------------------------------------------
# Lightweight In-Memory Supabase Query Double for Full FastAPI Endpoint Tests
# ----------------------------------------------------------------------------
class _MockResponse:
    def __init__(self, data: list[dict[str, Any]]):
        self.data = data


class _MockQuery:
    def __init__(self, store: dict[str, list[dict[str, Any]]], table: str):
        self.store = store
        self.table = table
        self._op = "select"
        self._payload: Any = None
        self._filters: list[tuple[str, str, Any]] = []
        self._orders: list[tuple[str, bool]] = []
        self._limit: int | None = None

    def select(self, *_args: Any) -> "_MockQuery":
        self._op = "select"
        return self

    def insert(self, payload: Any) -> "_MockQuery":
        self._op = "insert"
        self._payload = payload
        return self

    def update(self, payload: dict[str, Any]) -> "_MockQuery":
        self._op = "update"
        self._payload = payload
        return self

    def delete(self) -> "_MockQuery":
        self._op = "delete"
        return self

    def eq(self, col: str, val: Any) -> "_MockQuery":
        self._filters.append(("eq", col, val))
        return self

    def in_(self, col: str, vals: list[Any]) -> "_MockQuery":
        self._filters.append(("in", col, set(vals)))
        return self

    def order(self, col: str, desc: bool = False) -> "_MockQuery":
        self._orders.append((col, desc))
        return self

    def limit(self, n: int) -> "_MockQuery":
        self._limit = n
        return self

    def _matches(self, row: dict[str, Any]) -> bool:
        for op, col, val in self._filters:
            if op == "eq" and row.get(col) != val:
                return False
            if op == "in" and row.get(col) not in val:
                return False
        return True

    def execute(self) -> _MockResponse:
        rows = self.store.setdefault(self.table, [])
        if self._op == "select":
            matched = [copy.deepcopy(r) for r in rows if self._matches(r)]
            for col, desc in reversed(self._orders):
                matched.sort(key=lambda r: (r.get(col) is None, r.get(col)), reverse=desc)
            if self._limit is not None:
                matched = matched[: self._limit]
            return _MockResponse(matched)

        if self._op == "insert":
            items = self._payload if isinstance(self._payload, list) else [self._payload]
            inserted = []
            for item in items:
                row = copy.deepcopy(item)
                row.setdefault("id", str(uuid4()))
                if self.table == "announcements":
                    row.setdefault("published_at", datetime.now(timezone.utc).isoformat())
                if self.table in ("equipment_logs", "activity_logs"):
                    row.setdefault("created_at", datetime.now(timezone.utc).isoformat())
                if self.table == "tournament_registrations":
                    row.setdefault("registration_date", datetime.now(timezone.utc).isoformat())
                if self.table in ("attendance", "player_statistics"):
                    row.setdefault("recorded_at", datetime.now(timezone.utc).isoformat())
                if self.table == "coaches" and not row.get("full_name"):
                    row["full_name"] = f"{row.get('first_name', '')} {row.get('last_name', '')}".strip()
                rows.append(row)
                inserted.append(copy.deepcopy(row))
            return _MockResponse(inserted)

        if self._op == "update":
            updated = []
            for r in rows:
                if self._matches(r):
                    r.update(copy.deepcopy(self._payload))
                    updated.append(copy.deepcopy(r))
            return _MockResponse(updated)

        if self._op == "delete":
            kept = [r for r in rows if not self._matches(r)]
            deleted = [r for r in rows if self._matches(r)]
            self.store[self.table] = kept
            return _MockResponse(deleted)

        return _MockResponse([])


class MockSupabaseDB:
    def __init__(self, initial: dict[str, list[dict[str, Any]]]):
        self.store = initial

    def table(self, name: str) -> _MockQuery:
        return _MockQuery(self.store, name)


def _seed_mock_db() -> MockSupabaseDB:
    tourn_id = "a0000000-0000-4000-8000-000000000001"
    bball_id = "b0000000-0000-4000-8000-000000000001"
    vball_id = "b0000000-0000-4000-8000-000000000003"
    sprint_id = "b0000000-0000-4000-8000-000000000017"
    chess_id = "b0000000-0000-4000-8000-000000000022"
    venue1 = "c0000000-0000-4000-8000-000000000001"
    team1 = "d0000000-0000-4000-8000-000000000001"
    team2 = "d0000000-0000-4000-8000-000000000002"
    ath1 = "e0000000-0000-4000-8000-000000000001"
    ath2 = "e0000000-0000-4000-8000-000000000002"
    ath3 = "e0000000-0000-4000-8000-000000000003"
    eq1 = "a1000000-0000-4000-8000-000000000001"

    return MockSupabaseDB(
        {
            "tournaments": [{"id": tourn_id, "name": "2026 Festival", "season": "2026", "start_date": "2026-12-01", "end_date": "2026-12-30", "status": "active", "included_sport_ids": [bball_id, vball_id]}],
            "event_sports": [
                {"id": "es1", "event_id": tourn_id, "sport_id": bball_id},
                {"id": "es2", "event_id": tourn_id, "sport_id": vball_id},
            ],
            "sports": [
                {"id": bball_id, "name": "Basketball", "slug": "basketball", "category": "team_ball_net", "participant_type": "team", "scoring_type": "points", "min_players": 2, "max_players": 5, "divisions": ["Men's"], "rules_config": {"periods": 4, "allow_draw": False, "win_points": 2, "loss_points": 1}, "is_active": True},
                {"id": vball_id, "name": "Volleyball", "slug": "volleyball", "category": "team_ball_net", "participant_type": "team", "scoring_type": "sets", "min_players": 2, "max_players": 6, "divisions": ["Women's"], "rules_config": {"best_of_sets": 5, "points_per_set": 25, "deciding_set_points": 15, "win_by": 2, "win_points": 3, "loss_points": 0}, "is_active": True},
                {"id": sprint_id, "name": "Track & Field - Sprints", "slug": "track-sprints", "category": "timed_measured_race", "participant_type": "individual", "scoring_type": "time_asc", "min_players": 1, "max_players": 1, "divisions": ["Men's 100m"], "rules_config": {"unit": "seconds", "lanes": 8, "medal_points": [10, 8, 6]}, "is_active": True},
                {"id": chess_id, "name": "Chess", "slug": "chess", "category": "mind_judged_esports", "participant_type": "individual", "scoring_type": "match_points", "min_players": 1, "max_players": 1, "divisions": ["Rapid Open"], "rules_config": {"format": "chess", "win_points": 1.0, "draw_points": 0.5, "loss_points": 0.0}, "is_active": True},
            ],
            "venues": [{"id": venue1, "name": "Main Arena Court A", "venue_type": "Hardwood", "location": "North Complex", "capacity": 4000, "supported_sports": ["Basketball"], "status": "available"}],
            "teams": [
                {"id": team1, "tournament_id": tourn_id, "sport_id": bball_id, "name": "Falcons", "short_code": "FAL", "division": "Men's", "status": "active", "coach_id": "coach-1"},
                {"id": team2, "tournament_id": tourn_id, "sport_id": bball_id, "name": "Spartans", "short_code": "SPA", "division": "Men's", "status": "active", "coach_id": "coach-2"},
            ],
            "athletes": [
                {"id": ath1, "player_number": "PLR-0001", "full_name": "Rafael Mendoza", "jersey_number": 7, "gender": "Male", "status": "ACTIVE", "is_eligible": True, "medical_clearance": True},
                {"id": ath2, "player_number": "PLR-0002", "full_name": "Gabriel Santos", "jersey_number": 11, "gender": "Male", "status": "ACTIVE", "is_eligible": True, "medical_clearance": True},
                {"id": ath3, "player_number": "PLR-0003", "full_name": "Jayson Lim", "jersey_number": 23, "gender": "Male", "status": "ACTIVE", "is_eligible": True, "medical_clearance": True},
            ],
            "team_rosters": [
                {"id": "r1", "team_id": team1, "athlete_id": ath1, "tournament_id": tourn_id, "sport_id": bball_id, "is_active": True},
                {"id": "r2", "team_id": team1, "athlete_id": ath2, "tournament_id": tourn_id, "sport_id": bball_id, "is_active": True},
                {"id": "r3", "team_id": team2, "athlete_id": ath3, "tournament_id": tourn_id, "sport_id": bball_id, "is_active": True},
            ],
            "matches": [],
            "match_participants": [],
            "equipment": [{"id": eq1, "name": "FIBA Basketballs", "sport_id": bball_id, "category": "Balls", "total_quantity": 10, "available_quantity": 8, "condition": "good", "status": "available"}],
            "equipment_logs": [],
            "announcements": [],
            "profiles": [],
            "tournament_registrations": [],
            "attendance": [],
            "player_statistics": [],
            "activity_logs": [],
        }
    )


# ----------------------------------------------------------------------------
# 1. Scoring Engine Tests (All 4 Universal Sport Categories)
# ----------------------------------------------------------------------------
def test_scoring_points_and_draw_guard():
    rules = {"periods": 4, "allow_draw": False}
    ev = evaluate_match_score(
        "points",
        rules,
        {"team_a_periods": [22, 18, 24, 20], "team_b_periods": [19, 20, 17, 21]},
        finalize=True,
    )
    assert ev.winner_side == "team_a"
    assert ev.score_details["team_a_total"] == 84
    assert ev.score_details["team_b_total"] == 77

    with pytest.raises(ScoreValidationError):
        evaluate_match_score(
            "points",
            rules,
            {"team_a_periods": [20, 20], "team_b_periods": [20, 20]},
            finalize=True,
        )


def test_scoring_sets_volleyball_and_badminton_cap():
    vb_rules = {"best_of_sets": 5, "points_per_set": 25, "deciding_set_points": 15, "win_by": 2}
    ev = evaluate_match_score(
        "sets",
        vb_rules,
        {"sets": [{"set_number": 1, "a": 25, "b": 21}, {"set_number": 2, "a": 25, "b": 23}, {"set_number": 3, "a": 25, "b": 19}]},
        finalize=True,
    )
    assert ev.winner_side == "team_a"
    assert ev.score_details["sets_won_a"] == 3

    bd_rules = {"best_of_sets": 3, "points_per_set": 21, "cap_points": 30, "win_by": 2}
    ev_bd = evaluate_match_score(
        "sets",
        bd_rules,
        {"sets": [{"set_number": 1, "a": 30, "b": 29}, {"set_number": 2, "a": 21, "b": 15}]},
        finalize=True,
    )
    assert ev_bd.winner_side == "team_a"


def test_scoring_combat_rounds_and_ko():
    rules = {"rounds": 3, "allow_ko": True}
    ev = evaluate_match_score(
        "rounds",
        rules,
        {"rounds": [{"round": 1, "a": 10, "b": 9}, {"round": 2, "a": 8, "b": 10}], "decision": "KO", "winner_side": "team_b"},
        finalize=True,
    )
    assert ev.winner_side == "team_b"
    assert ev.score_details["decision"] == "KO"


def test_scoring_race_time_asc_and_distance_desc_and_ties():
    ev_time = evaluate_match_score(
        "time_asc",
        {"medal_points": [10, 8, 6, 5]},
        {
            "entries": [
                {"athlete_id": "a1", "name": "Runner 1", "lane": 1, "time_str": "1:04.20", "status": "finished"},
                {"athlete_id": "a2", "name": "Runner 2", "lane": 2, "time_seconds": 62.50, "status": "finished"},
                {"athlete_id": "a3", "name": "Runner 3", "lane": 3, "time_seconds": 62.50, "status": "finished"},
                {"athlete_id": "a4", "name": "Runner 4", "lane": 4, "status": "dnf"},
            ]
        },
        finalize=True,
    )
    ranked = {e["athlete_id"]: e for e in ev_time.participant_results}
    assert ranked["a2"]["placement"] == 1
    assert ranked["a3"]["placement"] == 1
    assert ranked["a1"]["placement"] == 3
    assert ranked["a4"]["placement"] is None

    ev_dist = evaluate_match_score(
        "distance_desc",
        {"medal_points": [10, 8, 6]},
        {
            "entries": [
                {"athlete_id": "j1", "name": "Jumper 1", "attempts": [6.85, 7.12, None], "status": "finished"},
                {"athlete_id": "j2", "name": "Jumper 2", "attempts": [7.40, 7.30], "status": "finished"},
            ]
        },
        finalize=True,
    )
    dist_map = {e["athlete_id"]: e for e in ev_dist.participant_results}
    assert dist_map["j2"]["placement"] == 1
    assert dist_map["j1"]["distance_meters"] == 7.12


def test_scoring_chess_esports_and_judged():
    chess_ev = evaluate_match_score("match_points", {"format": "chess"}, {"result": "0.5-0.5"}, finalize=True)
    assert chess_ev.is_draw is True
    assert chess_ev.score_details["a_points"] == 0.5

    mlbb_ev = evaluate_match_score(
        "match_points",
        {"format": "series_maps", "best_of": 3, "win_points": 3, "loss_points": 0},
        {"maps": [{"map_number": 1, "a": 1, "b": 0}, {"map_number": 2, "a": 0, "b": 1}, {"map_number": 3, "a": 1, "b": 0}]},
        finalize=True,
    )
    assert mlbb_ev.winner_side == "team_a"
    assert mlbb_ev.score_details["a_points"] == 3.0

    judged_ev = evaluate_match_score(
        "judged_score",
        {"max_score": 10, "medal_points": [10, 8]},
        {
            "entries": [
                {"team_id": "d1", "name": "Pair A", "criteria_scores": {"Technique": 9.5, "Musicality": 9.0}, "deductions": 0.5, "status": "finished"},
                {"team_id": "d2", "name": "Pair B", "criteria_scores": {"Technique": 9.2, "Musicality": 9.6}, "deductions": 0.0, "status": "finished"},
            ]
        },
        finalize=True,
    )
    j_map = {e["team_id"]: e for e in judged_ev.participant_results}
    assert j_map["d2"]["placement"] == 1
    assert j_map["d1"]["net_score"] == 18.0


# ----------------------------------------------------------------------------
# 2. Scheduler & Conflict Checker Tests
# ----------------------------------------------------------------------------
def test_scheduler_conflict_checker_and_generators():
    t0 = datetime(2026, 12, 10, 9, 0, tzinfo=timezone.utc)
    existing = [
        {
            "id": "m-exist",
            "venue_id": "v1",
            "team_a_id": "t1",
            "team_b_id": "t2",
            "scheduled_start": t0.isoformat(),
            "scheduled_end": (t0 + timedelta(minutes=60)).isoformat(),
            "status": "scheduled",
        }
    ]

    conflicts = check_schedule_conflicts(
        existing,
        venue_id="v1",
        scheduled_start=t0 + timedelta(minutes=30),
        scheduled_end=t0 + timedelta(minutes=90),
        team_ids=["t1", "t3"],
    )
    assert len(conflicts) == 1
    assert "venue_double_booking" in conflicts[0]["reasons"]
    assert "team_double_booking" in conflicts[0]["reasons"]

    # Round-robin for 4 teams = 6 unique matches
    rr = generate_round_robin_matches(
        tournament_id="tr1",
        sport_id="sp1",
        division="Men's",
        team_ids=["t1", "t2", "t3", "t4"],
        venue_ids=["v1"],
        start_time=t0,
        existing_matches=existing,
    )
    assert len(rr) == 6
    assert all(m["scheduled_start"] >= (t0 + timedelta(minutes=60)).isoformat() for m in rr)

    # Single-elimination for 3 teams -> bracket size 4 with 1 Round-1 BYE auto-advanced to Final
    elim = generate_single_elimination_matches(
        tournament_id="tr1",
        sport_id="sp1",
        division="Men's",
        team_ids=["t1", "t2", "t3"],
        venue_ids=["v1"],
        start_time=t0 + timedelta(days=1),
    )
    assert len(elim) == 3  # 2 SF + 1 FINAL
    bye_match = next(m for m in elim if m["score_details"].get("bye"))
    final_match = next(m for m in elim if m["round_number"] == 2)
    assert bye_match["status"] == "completed"
    assert final_match["team_a_id"] == bye_match["winner_team_id"] or final_match["team_b_id"] == bye_match["winner_team_id"]

    # Multi-lane heats for 10 runners, 8 lanes -> 2 balanced heats (5 + 5)
    heats, parts = generate_heat_matches(
        tournament_id="tr1",
        sport_id="sp-track",
        division="100m",
        venue_id="v-track",
        start_time=t0 + timedelta(days=2),
        lanes_per_heat=8,
        athlete_ids=[f"ath-{i}" for i in range(10)],
    )
    assert len(heats) == 2
    assert len(parts) == 10


# ----------------------------------------------------------------------------
# 3. FastAPI Endpoint Integration, RBAC, Roster Enforcement & CSV Tests
# ----------------------------------------------------------------------------
def test_api_end_to_end_rbac_roster_scoring_and_csv():
    mock_db = _seed_mock_db()
    current_actor = {"user": AuthUser(id="admin-1", email="admin@test.local", role="admin", full_name="Admin User")}

    app.dependency_overrides[get_db] = lambda: mock_db
    app.dependency_overrides[get_current_user] = lambda: current_actor["user"]
    app.dependency_overrides[get_optional_user] = lambda: current_actor["user"]

    try:
        client = TestClient(app)

        # Health check
        assert client.get("/api/health").status_code == 200

        # Non-admin blocked from adding a sport
        current_actor["user"] = AuthUser(id="ath-u", email="a@test.local", role="athlete", full_name="Ath")
        r_forbid = client.post(
            "/api/sports",
            json={
                "name": "Pickleball",
                "category": "individual_dual_combat",
                "participant_type": "doubles",
                "scoring_type": "sets",
                "min_players": 1,
                "max_players": 2,
            },
        )
        assert r_forbid.status_code == 403

        # Admin creates sport
        current_actor["user"] = AuthUser(id="admin-1", email="admin@test.local", role="admin", full_name="Admin")
        r_sp = client.post(
            "/api/sports",
            json={
                "name": "Pickleball",
                "category": "individual_dual_combat",
                "participant_type": "doubles",
                "scoring_type": "sets",
                "min_players": 1,
                "max_players": 2,
            },
        )
        assert r_sp.status_code == 201

        # Duplicate active athlete registration in same tournament & sport blocked (409)
        t_team1 = "d0000000-0000-4000-8000-000000000001"
        t_team2 = "d0000000-0000-4000-8000-000000000002"
        ath1 = "e0000000-0000-4000-8000-000000000001"
        r_dup = client.post(f"/api/teams/{t_team2}/roster", json={"athlete_id": ath1})
        assert r_dup.status_code == 409

        # Min_players rule blocks scheduling Team 2 (only 1/2 players)
        t0 = datetime(2026, 12, 12, 10, 0, tzinfo=timezone.utc)
        r_under = client.post(
            "/api/matches",
            json={
                "tournament_id": "a0000000-0000-4000-8000-000000000001",
                "sport_id": "b0000000-0000-4000-8000-000000000001",
                "venue_id": "c0000000-0000-4000-8000-000000000001",
                "division": "Men's",
                "team_a_id": t_team1,
                "team_b_id": t_team2,
                "scheduled_start": t0.isoformat(),
                "scheduled_end": (t0 + timedelta(minutes=90)).isoformat(),
            },
        )
        assert r_under.status_code == 400

        # Add a new eligible athlete to Team 2 so it meets min_players (2), then schedule succeeds
        new_ath = client.post("/api/athletes", json={"full_name": "Carlo V", "is_eligible": True, "medical_clearance": True}).json()
        assert client.post(f"/api/teams/{t_team2}/roster", json={"athlete_id": new_ath["id"]}).status_code == 201

        r_match = client.post(
            "/api/matches",
            json={
                "tournament_id": "a0000000-0000-4000-8000-000000000001",
                "sport_id": "b0000000-0000-4000-8000-000000000001",
                "venue_id": "c0000000-0000-4000-8000-000000000001",
                "division": "Men's",
                "team_a_id": t_team1,
                "team_b_id": t_team2,
                "scheduled_start": t0.isoformat(),
                "scheduled_end": (t0 + timedelta(minutes=90)).isoformat(),
            },
        )
        assert r_match.status_code == 201
        match_id = r_match.json()["id"]

        # Overlapping booking on same venue returns 409 Conflict
        r_conflict = client.post(
            "/api/matches",
            json={
                "tournament_id": "a0000000-0000-4000-8000-000000000001",
                "sport_id": "b0000000-0000-4000-8000-000000000001",
                "venue_id": "c0000000-0000-4000-8000-000000000001",
                "division": "Men's",
                "team_a_id": t_team1,
                "team_b_id": t_team2,
                "scheduled_start": (t0 + timedelta(minutes=30)).isoformat(),
                "scheduled_end": (t0 + timedelta(minutes=120)).isoformat(),
            },
        )
        assert r_conflict.status_code == 409

        # Scorekeeper finalizes match score -> updates standings
        current_actor["user"] = AuthUser(id="sk-1", email="sk@test.local", role="scorekeeper", full_name="Scorekeeper")
        r_score = client.post(
            f"/api/matches/{match_id}/score",
            json={
                "finalize": True,
                "payload": {"team_a_periods": [25, 20, 22, 18], "team_b_periods": [18, 22, 19, 20]},
            },
        )
        assert r_score.status_code == 200
        assert r_score.json()["match"]["winner_team_id"] == t_team1

        # Standings & CSV exports
        r_std = client.get("/api/standings/b0000000-0000-4000-8000-000000000001")
        assert r_std.status_code == 200
        assert r_std.json()["rows"][0]["team_id"] == t_team1
        assert r_std.json()["rows"][0]["wins"] == 1

        r_csv = client.get("/api/reports/standings.csv?sport_id=b0000000-0000-4000-8000-000000000001")
        assert r_csv.status_code == 200
        assert "Falcons" in r_csv.text

        r_sched_csv = client.get("/api/reports/schedule.csv")
        assert r_sched_csv.status_code == 200
        assert "Main Arena Court A" in r_sched_csv.text

        # Equipment checkout & checkin
        eq_id = "a1000000-0000-4000-8000-000000000001"
        assert client.post(f"/api/equipment/{eq_id}/checkout", json={"quantity": 3}).json()["available_quantity"] == 5
        assert client.post(f"/api/equipment/{eq_id}/checkin", json={"quantity": 2}).json()["available_quantity"] == 7
    finally:
        app.dependency_overrides.clear()


def test_leaderboard_and_athletes_rbac_endpoints():
    mock_db = _seed_mock_db()
    app.dependency_overrides[get_db] = lambda: mock_db

    try:
        client = TestClient(app)

        # Unauthenticated access to athletes endpoint must fail cleanly with 401
        r_unauth = client.get("/api/athletes")
        assert r_unauth.status_code == 401

        # Standings for race sport remains accessible and returns leaderboard shape
        r_lb = client.get("/api/standings/b0000000-0000-4000-8000-000000000017")
        assert r_lb.status_code == 200
        assert r_lb.json()["mode"] == "leaderboard"

        # Leaderboard standings also handles calculate_standings helper directly
        lb = calculate_standings(
            sport=mock_db.store["sports"][2],
            teams=[],
            matches=[
                {
                    "id": "m-race-1",
                    "status": "completed",
                    "score_details": {
                        "entries": [
                            {"athlete_id": "e0000000-0000-4000-8000-000000000001", "name": "Rafael Mendoza", "placement": 1, "points_awarded": 10, "result_display": "10.82s"},
                        ]
                    },
                }
            ],
            participants=[],
            athletes_by_id={},
        )
        assert lb["rows"][0]["name"] == "Rafael Mendoza"
        assert lb["rows"][0]["gold"] == 1
    finally:
        app.dependency_overrides.clear()


def test_manual_event_creation_with_included_sports():
    mock_db = _seed_mock_db()
    bball_id = "b0000000-0000-4000-8000-000000000001"
    chess_id = "b0000000-0000-4000-8000-000000000022"
    actor = {"user": AuthUser(id="sk-1", email="sk@test.local", role="scorekeeper", full_name="Scorekeeper")}
    app.dependency_overrides[get_db] = lambda: mock_db
    app.dependency_overrides[get_current_user] = lambda: actor["user"]

    try:
        client = TestClient(app)

        # Scorekeeper cannot create an event (admin only -> 403)
        r_forbid = client.post(
            "/api/tournaments",
            json={
                "name": "ACLC Palaro",
                "season": "2026",
                "start_date": "2026-12-10",
                "end_date": "2026-12-20",
                "included_sport_ids": [bball_id],
            },
        )
        assert r_forbid.status_code == 403

        # Admin manually creates an event titled "ACLC Palaro" with selected sports
        actor["user"] = AuthUser(id="admin-1", email="admin@test.local", role="admin", full_name="Admin")
        r_ev = client.post(
            "/api/tournaments",
            json={
                "name": "ACLC Palaro",
                "season": "2026",
                "category_name": "Campus Intramurals",
                "format": "MIXED",
                "start_date": "2026-12-10",
                "end_date": "2026-12-20",
                "included_sport_ids": [bball_id, chess_id],
            },
        )
        assert r_ev.status_code == 201
        created = r_ev.json()
        assert created["name"] == "ACLC Palaro"
        assert set(created["included_sport_ids"]) == {bball_id, chess_id}
        assert len(created["included_sports"]) == 2
        ev_id = created["id"]

        # Update event included sports
        r_patch = client.patch(f"/api/tournaments/{ev_id}", json={"included_sport_ids": [bball_id]})
        assert r_patch.status_code == 200
        assert r_patch.json()["included_sport_ids"] == [bball_id]
    finally:
        app.dependency_overrides.clear()


def test_proposal_domain_structures_and_algorithms():
    from server.services.domain import (
        PlayerHashMap,
        ScheduleDraftStack,
        SchedulePriorityQueue,
        ScheduleQueue,
        TeamVenueGraph,
        TournamentBracketTree,
        merge_sort_games,
    )

    hm = PlayerHashMap([{"id": "p1", "player_number": "PLR-0001", "full_name": "Alex"}])
    assert hm.get_by_player_number("plr-0001")["full_name"] == "Alex"

    stack = ScheduleDraftStack()
    stack.push({"match": 1})
    stack.push({"match": 2})
    assert stack.pop()["match"] == 2
    assert stack.peek()["match"] == 1

    queue = ScheduleQueue([{"id": "g1"}, {"id": "g2"}])
    assert queue.dequeue()["id"] == "g1"

    m_late = {"id": "m2", "scheduled_start": "2026-12-10T14:00:00Z", "round_number": 1, "match_number": 2}
    m_early = {"id": "m1", "scheduled_start": "2026-12-10T09:00:00Z", "round_number": 1, "match_number": 1}
    sorted_games = merge_sort_games([m_late, m_early])
    assert [m["id"] for m in sorted_games] == ["m1", "m2"]

    pq = SchedulePriorityQueue()
    pq.push(m_late)
    pq.push(m_early)
    assert [m["id"] for m in pq.pop_all_sorted()] == ["m1", "m2"]

    graph = TeamVenueGraph.from_matches([{"id": "m1", "venue_id": "v1", "team_a_id": "t1", "team_b_id": "t2"}])
    assert "t2" in graph.team_opponents["t1"]
    assert graph.venue_matches["v1"] == ["m1"]

    tree = TournamentBracketTree([
        {"id": "sf1", "round_number": 1, "match_number": 1, "bracket_slot": "SF1"},
        {"id": "sf2", "round_number": 1, "match_number": 2, "bracket_slot": "SF2"},
        {"id": "fin", "round_number": 2, "match_number": 1, "bracket_slot": "FIN"},
    ])
    summary = tree.to_summary()
    assert summary["total_rounds"] == 2
    assert summary["rounds"]["2"][0]["feeds_from"] == ["sf1", "sf2"]


def test_proposal_modules_rbac_integrity_and_exports():
    mock_db = _seed_mock_db()
    tourn_id = "a0000000-0000-4000-8000-000000000001"
    bball_id = "b0000000-0000-4000-8000-000000000001"
    venue1 = "c0000000-0000-4000-8000-000000000001"
    team1 = "d0000000-0000-4000-8000-000000000001"
    team2 = "d0000000-0000-4000-8000-000000000002"
    ath1 = "e0000000-0000-4000-8000-000000000001"
    ath3 = "e0000000-0000-4000-8000-000000000003"

    actor = {"user": AuthUser(id="admin-1", email="admin@test.local", role="admin", full_name="Admin")}
    app.dependency_overrides[get_db] = lambda: mock_db
    app.dependency_overrides[get_current_user] = lambda: actor["user"]
    app.dependency_overrides[get_optional_user] = lambda: actor["user"]

    try:
        client = TestClient(app)

        # 1. Athlete player_number uniqueness (409) & auto-generation
        r_dup = client.post("/api/athletes", json={"full_name": "Dup Player", "player_number": "PLR-0001"})
        assert r_dup.status_code == 409

        r_ath4 = client.post(
            "/api/athletes",
            json={"full_name": "Carlo Reyes", "gender": "Male", "jersey_number": 9, "is_eligible": True, "medical_clearance": True},
        )
        assert r_ath4.status_code == 201
        assert r_ath4.json()["player_number"].startswith("PLR-")
        ath4_id = r_ath4.json()["id"]
        client.post(f"/api/teams/{team2}/roster", json={"athlete_id": ath4_id})

        # 2. Admin submits & reviews team registration; Non-admin cannot register/approve
        actor["user"] = AuthUser(id="sk-1", email="sk@test.local", role="scorekeeper", full_name="Scorekeeper")
        assert client.post("/api/registrations", json={"tournament_id": tourn_id, "team_id": team1}).status_code == 403

        actor["user"] = AuthUser(id="admin-1", email="admin@test.local", role="admin", full_name="Admin")
        r_reg = client.post("/api/registrations", json={"tournament_id": tourn_id, "team_id": team1, "notes": "Verified"})
        assert r_reg.status_code == 201
        assert r_reg.json()["status"] == "APPROVED"
        reg_id = r_reg.json()["id"]

        actor["user"] = AuthUser(id="ath-1", email="a1@test.local", role="athlete", full_name="Athlete")
        assert client.patch(f"/api/registrations/{reg_id}", json={"status": "PENDING"}).status_code == 403

        actor["user"] = AuthUser(id="admin-1", email="admin@test.local", role="admin", full_name="Admin")
        r_approve = client.patch(f"/api/registrations/{reg_id}", json={"status": "APPROVED", "notes": "Confirmed"})
        assert r_approve.status_code == 200
        assert r_approve.json()["status"] == "APPROVED"

        r_tourn_up = client.patch(f"/api/tournaments/{tourn_id}", json={"format": "ROUND_ROBIN", "category_name": "Senior Varsity"})
        assert r_tourn_up.status_code == 200

        # 4. Batch Match Queue scheduling
        start = datetime.now(timezone.utc) + timedelta(days=3)
        r_batch = client.post(
            "/api/matches/batch",
            json={
                "matches": [
                    {
                        "tournament_id": tourn_id,
                        "sport_id": bball_id,
                        "venue_id": venue1,
                        "division": "Men's",
                        "team_a_id": team1,
                        "team_b_id": team2,
                        "scheduled_start": start.isoformat(),
                        "scheduled_end": (start + timedelta(minutes=60)).isoformat(),
                    }
                ]
            },
        )
        assert r_batch.status_code == 201
        match_id = r_batch.json()["matches"][0]["id"]

        # 5. Data Integrity Rule: Finalize score, then require correction_reason to modify completed match
        actor["user"] = AuthUser(id="sk-1", email="sk@test.local", role="scorekeeper", full_name="Scorekeeper")
        r_fin = client.post(
            f"/api/matches/{match_id}/score",
            json={"finalize": True, "payload": {"team_a_periods": [22, 24], "team_b_periods": [18, 20]}},
        )
        assert r_fin.status_code == 200
        assert r_fin.json()["match"]["status"] == "completed"

        r_no_reason = client.post(
            f"/api/matches/{match_id}/score",
            json={"finalize": True, "payload": {"team_a_periods": [23, 24], "team_b_periods": [18, 20]}},
        )
        assert r_no_reason.status_code == 400

        r_with_reason = client.post(
            f"/api/matches/{match_id}/score",
            json={
                "finalize": True,
                "correction_reason": "Official scoresheet confirmed +1 two-point basket in Q1",
                "payload": {"team_a_periods": [24, 24], "team_b_periods": [18, 20]},
            },
        )
        assert r_with_reason.status_code == 200

        # 6. Game Attendance + Player Statistics + Athlete RBAC blocks
        r_att = client.put(
            f"/api/attendance/game/{match_id}",
            json={
                "entries": [
                    {"player_id": ath1, "team_id": team1, "status": "PRESENT", "notes": "Starter"},
                    {"player_id": ath3, "team_id": team2, "status": "EXCUSED", "notes": "Medical"},
                ]
            },
        )
        assert r_att.status_code == 200
        assert r_att.json()["counts"]["PRESENT"] == 1

        r_stats = client.put(
            f"/api/statistics/game/{match_id}",
            json={
                "entries": [
                    {"player_id": ath1, "team_id": team1, "points": 24, "assists": 6, "fouls": 2, "minutes_played": 32},
                ]
            },
        )
        assert r_stats.status_code == 200

        actor["user"] = AuthUser(id="ath-user", email="ath@test.local", role="athlete", full_name="Athlete")
        assert client.put(f"/api/attendance/game/{match_id}", json={"entries": [{"player_id": ath1, "status": "PRESENT"}]}).status_code == 403
        assert client.put(f"/api/statistics/game/{match_id}", json={"entries": [{"player_id": ath1, "points": 10}]}).status_code == 403

        # 7. Leaderboard, History, Sorted Queue, Audit Logs & 5 new CSVs
        r_lb = client.get("/api/statistics/leaderboard")
        assert r_lb.status_code == 200
        assert r_lb.json()[0]["total_points"] == 24

        r_hist = client.get(f"/api/athletes/{ath1}/history")
        assert r_hist.status_code == 200
        assert r_hist.json()["statistics_summary"]["total_points"] == 24

        r_sq = client.get("/api/schedule/sorted-queue")
        assert r_sq.status_code == 200
        assert r_sq.json()["total_matches"] == 1

        # Non-admin blocked from System Audit Logs & audit CSV (403)
        assert client.get("/api/audit-logs").status_code == 403
        assert client.get("/api/reports/audit.csv").status_code == 403

        for ep in ("teams.csv", "attendance.csv", "statistics.csv"):
            r_exp = client.get(f"/api/reports/{ep}")
            assert r_exp.status_code == 200
            assert len(r_exp.text.strip()) > 0

        # Admin can read System Audit Logs & export audit CSV
        actor["user"] = AuthUser(id="admin-1", email="admin@test.local", role="admin", full_name="Admin")
        r_audit = client.get("/api/audit-logs")
        assert r_audit.status_code == 200
        assert any(row["action"] == "SCORE_CORRECTED" for row in r_audit.json())
        r_audit_csv = client.get("/api/reports/audit.csv")
        assert r_audit_csv.status_code == 200
        assert "SCORE_CORRECTED" in r_audit_csv.text
    finally:
        app.dependency_overrides.clear()


def test_usernames_user_management_login_settings_event_teams_and_brackets():
    mock_db = _seed_mock_db()
    mock_db.store["profiles"] = [
        {"id": "11111111-1111-4111-8111-111111111111", "username": "admin", "email": "admin@sportsportal.com", "full_name": "Tournament Admin", "role": "admin", "is_active": True},
        {"id": "22222222-2222-4222-8222-222222222222", "username": "scorekeeper", "email": "scorekeeper@sportsportal.com", "full_name": "Official Scorekeeper", "role": "scorekeeper", "is_active": True},
        {"id": "33333333-3333-4333-8333-333333333333", "username": "athlete", "email": "athlete@sportsportal.com", "full_name": "Varsity Athlete", "role": "athlete", "is_active": True},
    ]
    mock_db.store["site_settings"] = []
    mock_db.store["announcements"] = []

    bball_id = "b0000000-0000-4000-8000-000000000001"
    chess_id = "b0000000-0000-4000-8000-000000000022"
    actor = {"user": AuthUser(id="11111111-1111-4111-8111-111111111111", username="admin", email="admin@sportsportal.com", role="admin", full_name="Tournament Admin")}
    app.dependency_overrides[get_db] = lambda: mock_db
    app.dependency_overrides[get_current_user] = lambda: actor["user"]
    app.dependency_overrides[get_optional_user] = lambda: actor["user"]

    try:
        client = TestClient(app)

        # 1. Resolve login identifier by username
        assert client.post("/api/auth/resolve-login", json={"identifier": "admin"}).json()["email"] == "admin@sportsportal.com"
        assert client.post("/api/auth/resolve-login", json={"identifier": "scorekeeper"}).json()["email"] == "scorekeeper@sportsportal.com"
        assert client.post("/api/auth/resolve-login", json={"identifier": "athlete"}).json()["email"] == "athlete@sportsportal.com"
        assert client.post("/api/auth/resolve-login", json={"identifier": "unknown_user"}).status_code == 404

        # 2. Admin User Management CRUD & self-protection
        assert len(client.get("/api/users").json()) == 3
        r_new_u = client.post(
            "/api/users",
            json={"username": "sk_two", "full_name": "Second Official", "role": "scorekeeper", "password": "Password123!"},
        )
        assert r_new_u.status_code == 201
        new_uid = r_new_u.json()["id"]
        assert client.patch(f"/api/users/{new_uid}", json={"is_active": False}).json()["is_active"] is False
        assert client.post("/api/auth/resolve-login", json={"identifier": "sk_two"}).status_code == 403
        assert client.delete("/api/users/11111111-1111-4111-8111-111111111111").status_code == 400
        assert client.delete(f"/api/users/{new_uid}").status_code == 204

        # 3. Editable Login Page Settings (Admin write, public read)
        r_put = client.put(
            "/api/settings/login",
            json={"brand_name": "CampusArena", "hero_title": "Welcome to Palaro Hub", "form_subtitle": "Enter your username"},
        )
        assert r_put.status_code == 200
        assert client.get("/api/settings/login").json()["brand_name"] == "CampusArena"

        # 4. Event creation with inline participating teams auto-enrolled across every included sport
        houses = [
            {"name": "White Eagles Society", "short_code": "WES", "color_hex": "#475569"},
            {"name": "Golden Dragon", "short_code": "GD", "color_hex": "#d97706"},
            {"name": "Black Bulls", "short_code": "BB", "color_hex": "#18181b"},
            {"name": "Red Phoenix", "short_code": "RP", "color_hex": "#dc2626"},
            {"name": "Gray Wolves", "short_code": "GW", "color_hex": "#64748b"},
        ]
        r_ev = client.post(
            "/api/tournaments",
            json={
                "name": "Annual Palaro",
                "season": "2026",
                "start_date": "2026-12-10",
                "end_date": "2026-12-20",
                "included_sport_ids": [bball_id, chess_id],
                "event_teams": houses,
            },
        )
        assert r_ev.status_code == 201
        ev = r_ev.json()
        assert ev["enrolled_team_entries"] == 10  # 5 teams x 2 sports
        bball_teams = [t for t in mock_db.store["teams"] if t["tournament_id"] == ev["id"] and t["sport_id"] == bball_id]
        assert len(bball_teams) == 5

        # 5. Generate 5-team Single-Elimination bracket with NO venues & skip_roster_check=True (auto-BYEs!)
        start = datetime.now(timezone.utc) + timedelta(days=2)
        r_br = client.post(
            "/api/matches/generate/single-elimination",
            json={
                "tournament_id": ev["id"],
                "sport_id": bball_id,
                "division": "Men's",
                "team_ids": [t["id"] for t in bball_teams],
                "venue_ids": [],
                "start_time": start.isoformat(),
                "skip_roster_check": True,
                "clear_existing": True,
            },
        )
        assert r_br.status_code == 201
        assert r_br.json()["created_count"] == 7  # 8-slot tree: 4 QF (3 BYEs + 1 play-in), 2 SF, 1 FINAL
        byes = [m for m in r_br.json()["matches"] if m["score_details"].get("bye")]
        assert len(byes) == 3

        # 6. Role-targeted Schedule Announcements & non-admin blocks
        client.post("/api/announcements", json={"category": "schedule", "title": "Athlete Call Time", "body": "Report 7AM", "target_role": "athlete", "priority": "important"})
        client.post("/api/announcements", json={"category": "schedule", "title": "Table Briefing", "body": "Bring tablets", "target_role": "scorekeeper", "priority": "normal"})
        client.post("/api/announcements", json={"category": "general", "title": "Opening Parade", "body": "Everyone at gym", "target_role": "all"})

        assert len(client.get("/api/announcements").json()) == 3  # Admin sees all

        actor["user"] = AuthUser(id="33333333-3333-4333-8333-333333333333", username="athlete", email="athlete@sportsportal.com", role="athlete", full_name="Varsity Athlete")
        ath_notices = [a["title"] for a in client.get("/api/announcements").json()]
        assert set(ath_notices) == {"Athlete Call Time", "Opening Parade"}
        assert client.get("/api/users").status_code == 403
        assert client.put("/api/settings/login", json={"brand_name": "Hack"}).status_code == 403

        actor["user"] = AuthUser(id="22222222-2222-4222-8222-222222222222", username="scorekeeper", email="scorekeeper@sportsportal.com", role="scorekeeper", full_name="Official Scorekeeper")
        sk_notices = [a["title"] for a in client.get("/api/announcements").json()]
        assert set(sk_notices) == {"Table Briefing", "Opening Parade"}
        assert client.get("/api/audit-logs").status_code == 403
    finally:
        app.dependency_overrides.clear()


def test_audit_hardening_validations_and_edge_cases():
    sp_id = str(uuid4())
    sp2_id = str(uuid4())
    ev_id = str(uuid4())
    venue_ok = str(uuid4())
    venue_maint = str(uuid4())
    ath1, ath2, ath3, ath4 = str(uuid4()), str(uuid4()), str(uuid4()), str(uuid4())

    mock_db = MockSupabaseDB(
        {
            "sports": [
                {
                    "id": sp_id,
                    "name": "Basketball",
                    "slug": "basketball",
                    "category": "team_ball_net",
                    "participant_type": "team",
                    "scoring_type": "points",
                    "min_players": 1,
                    "max_players": 12,
                    "divisions": ["Open"],
                    "rules_config": {"period_name": "Quarter", "periods_count": 4, "points_win": 2, "points_draw": 0, "points_loss": 0},
                    "is_active": True,
                },
                {
                    "id": sp2_id,
                    "name": "Volleyball",
                    "slug": "volleyball",
                    "category": "team_ball_net",
                    "participant_type": "team",
                    "scoring_type": "sets",
                    "min_players": 1,
                    "max_players": 12,
                    "divisions": ["Open"],
                    "rules_config": {"max_sets": 3, "sets_to_win": 2, "points_per_set": 25},
                    "is_active": True,
                },
            ],
            "tournaments": [
                {"id": ev_id, "name": "Audit Cup", "season": "2026", "start_date": "2026-12-10", "end_date": "2026-12-20", "status": "active", "included_sport_ids": [sp_id, sp2_id], "event_teams": []}
            ],
            "venues": [
                {"id": venue_ok, "name": "Court One", "venue_type": "Court", "location": "Gym", "capacity": 500, "status": "available"},
                {"id": venue_maint, "name": "Repairs Hall", "venue_type": "Court", "location": "Annex", "capacity": 200, "status": "maintenance"},
            ],
            "athletes": [
                {"id": ath1, "player_number": "PLR-01", "full_name": "Player One", "jersey_number": 7, "is_eligible": True, "medical_clearance": False, "status": "ACTIVE"},
                {"id": ath2, "player_number": "PLR-02", "full_name": "Player Two", "jersey_number": 7, "is_eligible": True, "medical_clearance": False, "status": "ACTIVE"},
                {"id": ath3, "player_number": "PLR-03", "full_name": "Player Three", "jersey_number": 11, "is_eligible": True, "medical_clearance": False, "status": "ACTIVE"},
                {"id": ath4, "player_number": "PLR-04", "full_name": "Player Four", "jersey_number": 12, "is_eligible": True, "medical_clearance": False, "status": "INACTIVE"},
            ],
            "teams": [],
            "team_rosters": [],
            "matches": [],
            "match_participants": [],
            "equipment": [],
            "equipment_logs": [],
            "tournament_registrations": [],
            "activity_logs": [],
        }
    )

    admin_actor = AuthUser(id="admin-1", email="admin@sportsportal.com", role="admin", full_name="Organizer")
    app.dependency_overrides[get_db] = lambda: mock_db
    app.dependency_overrides[get_current_user] = lambda: admin_actor
    app.dependency_overrides[get_optional_user] = lambda: admin_actor

    try:
        client = TestClient(app)

        # 1. eligible_only works without medical_clearance, while filtering INACTIVE athletes out
        elig_ids = {a["id"] for a in client.get("/api/athletes?eligible_only=true").json()}
        assert elig_ids == {ath1, ath2, ath3}

        # 2. Duplicate jersey blocked in initial team creation (409)
        r_dup_init = client.post(
            "/api/teams",
            json={"tournament_id": ev_id, "sport_id": sp_id, "name": "Alpha", "division": "Open", "athlete_ids": [ath1, ath2]},
        )
        assert r_dup_init.status_code == 409

        t1 = client.post(
            "/api/teams",
            json={"tournament_id": ev_id, "sport_id": sp_id, "name": "Alpha", "division": "Open", "athlete_ids": [ath1]},
        ).json()
        t2 = client.post(
            "/api/teams",
            json={"tournament_id": ev_id, "sport_id": sp_id, "name": "Beta", "division": "Open", "athlete_ids": [ath3]},
        ).json()
        t_other_sport = client.post(
            "/api/teams",
            json={"tournament_id": ev_id, "sport_id": sp2_id, "name": "VolleyAlpha", "division": "Open"},
        ).json()

        # 3. Duplicate jersey blocked when adding to roster (409), override jersey works (201) + edit roster entry works (200)
        assert client.post(f"/api/teams/{t1['id']}/roster", json={"athlete_id": ath2, "jersey_number": 7}).status_code == 409
        assert client.post(f"/api/teams/{t1['id']}/roster", json={"athlete_id": ath2, "jersey_number": 9}).status_code == 201
        assert client.patch(f"/api/teams/{t1['id']}/roster/{ath2}", json={"jersey_number": 7}).status_code == 409
        assert client.patch(f"/api/teams/{t1['id']}/roster/{ath2}", json={"jersey_number": 23, "role_in_team": "Captain"}).status_code == 200

        # 4. Duplicate rename guards across teams, venues, and sports (409)
        assert client.patch(f"/api/teams/{t2['id']}", json={"name": "alpha"}).status_code == 409
        assert client.post("/api/venues", json={"name": "court one", "venue_type": "Court", "location": "Gym"}).status_code == 409
        assert client.patch(f"/api/venues/{venue_maint}", json={"name": "Court One"}).status_code == 409
        assert client.patch(f"/api/sports/{sp2_id}", json={"name": "Basketball"}).status_code == 409

        # 5. Schedule update & bracket generation guards (maintenance venue & wrong sport team)
        start = datetime.now(timezone.utc) + timedelta(days=1)
        assert client.post(
            "/api/matches/generate/single-elimination",
            json={
                "tournament_id": ev_id,
                "sport_id": sp_id,
                "division": "Open",
                "team_ids": [t1["id"], t2["id"]],
                "venue_ids": [venue_maint],
                "start_time": start.isoformat(),
            },
        ).status_code == 400
        assert client.post(
            "/api/matches/generate/round-robin",
            json={
                "tournament_id": ev_id,
                "sport_id": sp_id,
                "division": "Open",
                "team_ids": [t1["id"], t_other_sport["id"]],
                "venue_ids": [venue_ok],
                "start_time": start.isoformat(),
            },
        ).status_code == 400

        m_res = client.post(
            "/api/matches",
            json={
                "tournament_id": ev_id,
                "sport_id": sp_id,
                "division": "Open",
                "venue_id": venue_ok,
                "team_a_id": t1["id"],
                "team_b_id": t2["id"],
                "scheduled_start": start.isoformat(),
                "scheduled_end": (start + timedelta(hours=1)).isoformat(),
            },
        )
        assert m_res.status_code == 201
        m_id = m_res.json()["id"]
        assert client.patch(f"/api/matches/{m_id}", json={"venue_id": venue_maint}).status_code == 400
        assert client.patch(f"/api/matches/{m_id}", json={"team_b_id": t_other_sport["id"]}).status_code == 400

        # 6. Bracket advancement guard when downstream match is already completed
        sf1 = str(uuid4())
        fin = str(uuid4())
        t3 = client.post("/api/teams", json={"tournament_id": ev_id, "sport_id": sp_id, "name": "Gamma", "division": "Open"}, ).json()
        mock_db.store["matches"].extend([
            {
                "id": fin,
                "tournament_id": ev_id,
                "sport_id": sp_id,
                "division": "Open",
                "match_format": "single_elimination",
                "round_number": 2,
                "match_number": 1,
                "team_a_id": t1["id"],
                "team_b_id": t3["id"],
                "winner_team_id": t1["id"],
                "status": "completed",
                "scheduled_start": (start + timedelta(hours=4)).isoformat(),
                "scheduled_end": (start + timedelta(hours=5)).isoformat(),
                "score_details": {},
            },
            {
                "id": sf1,
                "tournament_id": ev_id,
                "sport_id": sp_id,
                "division": "Open",
                "match_format": "single_elimination",
                "round_number": 1,
                "match_number": 1,
                "next_match_id": fin,
                "next_match_slot": "team_a",
                "team_a_id": t1["id"],
                "team_b_id": t2["id"],
                "winner_team_id": t1["id"],
                "status": "completed",
                "scheduled_start": (start + timedelta(hours=2)).isoformat(),
                "scheduled_end": (start + timedelta(hours=3)).isoformat(),
                "score_details": {},
            },
        ])
        r_flip = client.post(
            f"/api/matches/{sf1}/score",
            json={
                "finalize": True,
                "correction_reason": "Audit reversal test",
                "payload": {"team_a_periods": [10, 10, 10, 10], "team_b_periods": [20, 20, 20, 20]},
            },
        )
        assert r_flip.status_code == 409

        # 7. Equipment PATCH quantity vs loaned stock protection & check-in team clear
        eq = client.post("/api/equipment", json={"name": "Game Balls", "category": "Balls", "total_quantity": 5}).json()
        client.post(f"/api/equipment/{eq['id']}/checkout", json={"quantity": 3, "borrower_name": "Coach A", "team_id": t1["id"]})
        assert client.patch(f"/api/equipment/{eq['id']}", json={"total_quantity": 2}).status_code == 400
        patched_eq = client.patch(f"/api/equipment/{eq['id']}", json={"total_quantity": 6, "condition": "new"}).json()
        assert patched_eq["available_quantity"] == 3
        returned_eq = client.post(f"/api/equipment/{eq['id']}/checkin", json={"quantity": 3, "borrower_name": "Coach A"}).json()
        assert returned_eq["available_quantity"] == 6
        assert returned_eq["checked_out_to_team_id"] is None
    finally:
        app.dependency_overrides.clear()


def test_admin_full_crud_sports_bracketing_attendance_stats_equipment():
    mock_db = _seed_mock_db()
    bball_id = "b0000000-0000-4000-8000-000000000001"
    ath1 = "e0000000-0000-4000-8000-000000000001"
    eq1 = "a1000000-0000-4000-8000-000000000001"
    actor = {"user": AuthUser(id="admin-1", email="admin@test.local", role="admin", full_name="Admin")}
    app.dependency_overrides[get_db] = lambda: mock_db
    app.dependency_overrides[get_current_user] = lambda: actor["user"]

    try:
        client = TestClient(app)

        # 1. Sport persists per-sport bracketing format inside rules_config
        r_sp = client.post(
            "/api/sports",
            json={
                "name": "Sepak Takraw",
                "sport_code": "SPT",
                "category": "team_ball_net",
                "participant_type": "team",
                "scoring_type": "sets",
                "min_players": 3,
                "max_players": 5,
                "divisions": ["Open"],
                "rules_config": {"best_of_sets": 3, "points_per_set": 21, "bracket_type": "round_robin"},
            },
        )
        assert r_sp.status_code in (200, 201), r_sp.text
        sport = r_sp.json()
        assert sport["rules_config"]["bracket_type"] == "round_robin"

        # 2. Admin can edit the sport's bracketing format
        r_up = client.patch(
            f"/api/sports/{sport['id']}",
            json={"rules_config": {"best_of_sets": 3, "points_per_set": 21, "bracket_type": "single_elimination"}},
        )
        assert r_up.status_code == 200, r_up.text
        assert r_up.json()["rules_config"]["bracket_type"] == "single_elimination"

        # 3. Duplicate event names are rejected with 409
        body = {"name": "Dup Event", "season": "2026", "start_date": "2026-12-10", "end_date": "2026-12-12", "included_sport_ids": [bball_id]}
        assert client.post("/api/tournaments", json=body).status_code == 201
        assert client.post("/api/tournaments", json=body).status_code == 409

        # 4. Events expose each included sport's bracket_type via rules_config
        listed = client.get("/api/tournaments").json()
        dup_ev = next(t for t in listed if t["name"] == "Dup Event")
        assert "rules_config" in dup_ev["included_sports"][0]

        # 5. Equipment: direct available_quantity reconciliation (within bounds)
        r_eq = client.patch(f"/api/equipment/{eq1}", json={"available_quantity": 5})
        assert r_eq.status_code == 200, r_eq.text
        assert r_eq.json()["available_quantity"] == 5
        assert client.patch(f"/api/equipment/{eq1}", json={"available_quantity": 99}).status_code == 400

        # 6. Attendance & statistics entries are deletable by admin only
        att_id = str(uuid4())
        stat_id = str(uuid4())
        mock_db.store["attendance"].append({"id": att_id, "game_id": str(uuid4()), "player_id": ath1, "status": "PRESENT"})
        mock_db.store["player_statistics"].append({"id": stat_id, "game_id": str(uuid4()), "player_id": ath1, "points": 4})
        actor["user"] = AuthUser(id="sk-1", email="sk@test.local", role="scorekeeper", full_name="Scorekeeper")
        assert client.delete(f"/api/attendance/{att_id}").status_code == 403
        assert client.delete(f"/api/statistics/{stat_id}").status_code == 403
        actor["user"] = AuthUser(id="admin-1", email="admin@test.local", role="admin", full_name="Admin")
        assert client.delete(f"/api/attendance/{att_id}").status_code == 204
        assert client.delete(f"/api/statistics/{stat_id}").status_code == 204
        assert not mock_db.store["attendance"]
        assert not mock_db.store["player_statistics"]

        # 7. Updating event teams renames/updates metadata and prunes removed unreferenced teams
        ev_teams = [
            {"name": "Alpha", "short_code": "ALP", "color_hex": "#111111"},
            {"name": "Beta", "short_code": "BET", "color_hex": "#222222"},
        ]
        r_ev2 = client.post(
            "/api/tournaments",
            json={
                "name": "Sync Test Event",
                "season": "2026",
                "start_date": "2026-12-10",
                "end_date": "2026-12-15",
                "included_sport_ids": [bball_id],
                "event_teams": ev_teams,
            },
        )
        assert r_ev2.status_code == 201
        ev2_id = r_ev2.json()["id"]
        assert len([t for t in mock_db.store["teams"] if t["tournament_id"] == ev2_id]) == 2
        # Remove Beta, update Alpha's code/color, and add Gamma
        r_patch2 = client.patch(
            f"/api/tournaments/{ev2_id}",
            json={
                "event_teams": [
                    {"name": "Alpha", "short_code": "A1", "color_hex": "#999999"},
                    {"name": "Gamma", "short_code": "GAM", "color_hex": "#333333"},
                ]
            },
        )
        assert r_patch2.status_code == 200
        remaining_names = sorted(t["name"] for t in mock_db.store["teams"] if t["tournament_id"] == ev2_id)
        assert remaining_names == ["Alpha", "Gamma"]
        alpha_row = next(t for t in mock_db.store["teams"] if t["tournament_id"] == ev2_id and t["name"] == "Alpha")
        assert alpha_row["short_code"] == "A1"
        assert alpha_row["color_hex"] == "#999999"

        # 8. Editing match schedule metadata works when bracketed teams have 0 players yet
        empty_t1 = client.post("/api/teams", json={"tournament_id": ev2_id, "sport_id": bball_id, "name": "EmptyA", "division": "Men's"}).json()
        empty_t2 = client.post("/api/teams", json={"tournament_id": ev2_id, "sport_id": bball_id, "name": "EmptyB", "division": "Men's"}).json()
        r_m = client.post(
            "/api/matches",
            json={
                "tournament_id": ev2_id,
                "sport_id": bball_id,
                "division": "Men's",
                "team_a_id": empty_t1["id"],
                "team_b_id": empty_t2["id"],
                "scheduled_start": (datetime.now(timezone.utc) + timedelta(days=3)).isoformat(),
                "scheduled_end": (datetime.now(timezone.utc) + timedelta(days=3, hours=1)).isoformat(),
                "skip_roster_check": True,
            },
        )
        assert r_m.status_code == 201
        r_m_patch = client.patch(
            f"/api/matches/{r_m.json()['id']}",
            json={
                "team_a_id": empty_t1["id"],
                "team_b_id": empty_t2["id"],
                "bracket_slot": "QF-2A",
                "skip_roster_check": True,
            },
        )
        assert r_m_patch.status_code == 200
        assert r_m_patch.json()["bracket_slot"] == "QF-2A"
    finally:
        app.dependency_overrides.clear()