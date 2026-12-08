"""OOP Domain Models, Data Structures, and Algorithms aligned with the Sports Management System Proposal."""

from __future__ import annotations

import heapq
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Optional


@dataclass
class SportEntity:
    id: str
    name: str
    sport_code: str = ""
    category: str = "team_ball_net"
    scoring_type: str = "points"
    min_players: int = 1
    max_players: int = 1


@dataclass
class CoachEntity:
    id: str
    full_name: str
    specialization: str = ""
    assigned_sport_id: Optional[str] = None
    status: str = "active"


@dataclass
class PlayerEntity:
    id: str
    player_number: str
    full_name: str
    gender: Optional[str] = None
    jersey_number: Optional[int] = None
    position: Optional[str] = None
    status: str = "active"


@dataclass
class TeamEntity:
    id: str
    name: str
    short_code: str
    sport_id: str
    tournament_id: str
    coach_record_id: Optional[str] = None
    captain_player_id: Optional[str] = None
    status: str = "active"


@dataclass
class TournamentEntity:
    id: str
    name: str
    season: str
    sport_id: Optional[str] = None
    format: str = "mixed"
    status: str = "active"


@dataclass
class ScoreEntity:
    match_id: str
    team_a_score: Optional[float] = None
    team_b_score: Optional[float] = None
    winner_team_id: Optional[str] = None
    is_draw: bool = False
    details: dict[str, Any] = field(default_factory=dict)


@dataclass
class GameEntity:
    id: str
    tournament_id: str
    sport_id: str
    venue_id: Optional[str]
    scheduled_start: str
    scheduled_end: str
    round_number: int = 1
    match_number: int = 1
    team_a_id: Optional[str] = None
    team_b_id: Optional[str] = None
    status: str = "scheduled"


@dataclass
class TeamStandingEntity:
    team_id: str
    team_name: str
    wins: int = 0
    draws: int = 0
    losses: int = 0
    points: float = 0.0
    point_diff: float = 0.0


@dataclass
class AttendanceEntity:
    game_id: str
    athlete_id: str
    team_id: Optional[str] = None
    status: str = "present"
    remarks: Optional[str] = None


@dataclass
class PlayerStatisticsEntity:
    game_id: str
    athlete_id: str
    team_id: Optional[str] = None
    points: float = 0.0
    assists: int = 0
    fouls: int = 0
    minutes_played: int = 0


class PlayerHashMap:
    """O(1) lookup index mapping player_number and athlete id to player rows."""

    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self._by_id: dict[str, dict[str, Any]] = {}
        self._by_number: dict[str, dict[str, Any]] = {}
        for row in rows:
            rid = str(row.get("id") or "")
            if rid:
                self._by_id[rid] = row
            pnum = str(row.get("player_number") or "").strip().upper()
            if pnum:
                self._by_number[pnum] = row

    def get_by_id(self, athlete_id: str) -> Optional[dict[str, Any]]:
        return self._by_id.get(str(athlete_id))

    def get_by_player_number(self, player_number: str) -> Optional[dict[str, Any]]:
        return self._by_number.get(player_number.strip().upper())


class ScheduleQueue:
    """FIFO Queue used to stage and commit scheduled games in sequence."""

    def __init__(self, items: Optional[list[Any]] = None) -> None:
        self._queue: deque[Any] = deque(items or [])

    def enqueue(self, item: Any) -> None:
        self._queue.append(item)

    def dequeue(self) -> Any:
        return self._queue.popleft()

    def is_empty(self) -> bool:
        return len(self._queue) == 0

    def to_list(self) -> list[Any]:
        return list(self._queue)


class ScheduleDraftStack:
    """LIFO Stack for draft schedule staging & undo support prior to commit."""

    def __init__(self) -> None:
        self._stack: list[Any] = []

    def push(self, item: Any) -> None:
        self._stack.append(item)

    def pop(self) -> Any:
        if not self._stack:
            raise IndexError("Draft stack is empty.")
        return self._stack.pop()

    def peek(self) -> Optional[Any]:
        return self._stack[-1] if self._stack else None

    def size(self) -> int:
        return len(self._stack)


class SchedulePriorityQueue:
    """Min-heap PriorityQueue returning upcoming games ordered earliest-first."""

    def __init__(self) -> None:
        self._heap: list[tuple[str, int, int, int, dict[str, Any]]] = []
        self._seq = 0

    def push(self, game: dict[str, Any]) -> None:
        start_key = str(game.get("scheduled_start") or "")
        round_num = int(game.get("round_number") or 1)
        match_num = int(game.get("match_number") or 1)
        self._seq += 1
        heapq.heappush(self._heap, (start_key, round_num, match_num, self._seq, game))

    def pop_all_sorted(self) -> list[dict[str, Any]]:
        ordered: list[dict[str, Any]] = []
        while self._heap:
            ordered.append(heapq.heappop(self._heap)[4])
        return ordered


class TeamVenueGraph:
    """Graph representation connecting teams (matchups) and venues (assignments)."""

    def __init__(self) -> None:
        self.team_opponents: dict[str, set[str]] = {}
        self.venue_matches: dict[str, list[str]] = {}

    def add_match(self, match: dict[str, Any]) -> None:
        match_id = str(match.get("id") or "")
        venue_id = match.get("venue_id")
        if venue_id:
            self.venue_matches.setdefault(str(venue_id), []).append(match_id)

        team_a = match.get("team_a_id")
        team_b = match.get("team_b_id")
        if team_a and team_b:
            a, b = str(team_a), str(team_b)
            self.team_opponents.setdefault(a, set()).add(b)
            self.team_opponents.setdefault(b, set()).add(a)

    @classmethod
    def from_matches(cls, matches: list[dict[str, Any]]) -> "TeamVenueGraph":
        graph = cls()
        for match in matches:
            graph.add_match(match)
        return graph


@dataclass
class BracketNode:
    match_id: str
    round_number: int
    match_number: int
    bracket_slot: Optional[str] = None
    winner_team_id: Optional[str] = None
    children: list["BracketNode"] = field(default_factory=list)


class TournamentBracketTree:
    """Builds round-by-round knockout bracket nodes from tournament matches."""

    def __init__(self, matches: list[dict[str, Any]]) -> None:
        sorted_matches = sorted(
            matches,
            key=lambda m: (int(m.get("round_number") or 1), int(m.get("match_number") or 1)),
        )
        self.rounds: dict[int, list[BracketNode]] = {}
        for match in sorted_matches:
            rnum = int(match.get("round_number") or 1)
            node = BracketNode(
                match_id=str(match.get("id") or ""),
                round_number=rnum,
                match_number=int(match.get("match_number") or 1),
                bracket_slot=match.get("bracket_slot"),
                winner_team_id=match.get("winner_team_id"),
            )
            self.rounds.setdefault(rnum, []).append(node)

        round_keys = sorted(self.rounds.keys())
        for idx in range(1, len(round_keys)):
            prev_nodes = self.rounds[round_keys[idx - 1]]
            curr_nodes = self.rounds[round_keys[idx]]
            for pos, parent in enumerate(curr_nodes):
                left_idx = pos * 2
                if left_idx < len(prev_nodes):
                    parent.children.append(prev_nodes[left_idx])
                if left_idx + 1 < len(prev_nodes):
                    parent.children.append(prev_nodes[left_idx + 1])

    def to_summary(self) -> dict[str, Any]:
        return {
            "total_rounds": len(self.rounds),
            "rounds": {
                str(rnum): [
                    {
                        "match_id": n.match_id,
                        "bracket_slot": n.bracket_slot,
                        "winner_team_id": n.winner_team_id,
                        "feeds_from": [c.match_id for c in n.children],
                    }
                    for n in nodes
                ]
                for rnum, nodes in sorted(self.rounds.items())
            },
        }


def _game_sort_key(game: dict[str, Any]) -> tuple[datetime, int, int]:
    raw_start = str(game.get("scheduled_start") or "1970-01-01T00:00:00Z").replace("Z", "+00:00")
    try:
        dt = datetime.fromisoformat(raw_start)
    except ValueError:
        dt = datetime.min
    return (dt, int(game.get("round_number") or 1), int(game.get("match_number") or 1))


def merge_sort_games(games: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Explicit O(n log n) Merge Sort ordering games chronologically by round and match number."""
    if len(games) <= 1:
        return list(games)
    mid = len(games) // 2
    left = merge_sort_games(games[:mid])
    right = merge_sort_games(games[mid:])
    merged: list[dict[str, Any]] = []
    i = j = 0
    while i < len(left) and j < len(right):
        if _game_sort_key(left[i]) <= _game_sort_key(right[j]):
            merged.append(left[i])
            i += 1
        else:
            merged.append(right[j])
            j += 1
    merged.extend(left[i:])
    merged.extend(right[j:])
    return merged


class SportsManagementService:
    """Facade composing domain indices, schedule queue, priority queue, graph, and bracket tree."""

    def __init__(
        self,
        athletes: Optional[list[dict[str, Any]]] = None,
        matches: Optional[list[dict[str, Any]]] = None,
    ) -> None:
        self.player_index = PlayerHashMap(athletes or [])
        self.schedule_graph = TeamVenueGraph.from_matches(matches or [])
        self.upcoming_heap = SchedulePriorityQueue()
        for match in matches or []:
            if str(match.get("status") or "").lower() in {"scheduled", "live", "postponed"}:
                self.upcoming_heap.push(match)
        self.sorted_matches = merge_sort_games(matches or [])
