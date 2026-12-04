"""Pydantic v2 request and response schemas for the Sports Management System."""

from __future__ import annotations

from datetime import date, datetime
from enum import Enum
from typing import Any, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator


class UserRole(str, Enum):
    ADMIN = "admin"
    COACH = "coach"
    SCOREKEEPER = "scorekeeper"
    ATHLETE = "athlete"


class SportCategory(str, Enum):
    TEAM_BALL_NET = "team_ball_net"
    INDIVIDUAL_DUAL_COMBAT = "individual_dual_combat"
    TIMED_MEASURED_RACE = "timed_measured_race"
    MIND_JUDGED_ESPORTS = "mind_judged_esports"


class ParticipantType(str, Enum):
    TEAM = "team"
    INDIVIDUAL = "individual"
    DOUBLES = "doubles"


class ScoringType(str, Enum):
    POINTS = "points"
    SETS = "sets"
    ROUNDS = "rounds"
    TIME_ASC = "time_asc"
    DISTANCE_DESC = "distance_desc"
    MATCH_POINTS = "match_points"
    JUDGED_SCORE = "judged_score"


class MatchFormat(str, Enum):
    HEAD_TO_HEAD = "head_to_head"
    ROUND_ROBIN = "round_robin"
    SINGLE_ELIMINATION = "single_elimination"
    HEAT_RACE = "heat_race"


class MatchStatus(str, Enum):
    SCHEDULED = "scheduled"
    LIVE = "live"
    COMPLETED = "completed"
    POSTPONED = "postponed"
    CANCELLED = "cancelled"


# ----------------------------------------------------------------------------
# Sports & Tournaments
# ----------------------------------------------------------------------------
class SportCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    slug: Optional[str] = Field(None, max_length=120)
    category: SportCategory
    participant_type: ParticipantType
    scoring_type: ScoringType
    min_players: int = Field(1, ge=1, le=100)
    max_players: int = Field(1, ge=1, le=100)
    divisions: list[str] = Field(default_factory=lambda: ["Men's", "Women's", "Mixed"])
    rules_config: dict[str, Any] = Field(default_factory=dict)
    event_tier: Literal["major", "minor", "swimming"] = "minor"
    point_scale: Optional[dict[str, float]] = None
    is_active: bool = True

    @model_validator(mode="after")
    def validate_player_bounds(self) -> "SportCreate":
        if self.max_players < self.min_players:
            raise ValueError("max_players must be greater than or equal to min_players")
        return self


class SportUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=100)
    category: Optional[SportCategory] = None
    participant_type: Optional[ParticipantType] = None
    scoring_type: Optional[ScoringType] = None
    min_players: Optional[int] = Field(None, ge=1, le=100)
    max_players: Optional[int] = Field(None, ge=1, le=100)
    divisions: Optional[list[str]] = None
    rules_config: Optional[dict[str, Any]] = None
    event_tier: Optional[Literal["major", "minor", "swimming"]] = None
    point_scale: Optional[dict[str, float]] = None
    is_active: Optional[bool] = None


class TournamentCreate(BaseModel):
    name: str = Field(..., min_length=3, max_length=150)
    season: str = Field("2026", min_length=2, max_length=30)
    start_date: date
    end_date: date
    status: Literal["upcoming", "active", "completed", "archived"] = "active"
    description: Optional[str] = None

    @model_validator(mode="after")
    def validate_dates(self) -> "TournamentCreate":
        if self.end_date < self.start_date:
            raise ValueError("end_date must be on or after start_date")
        return self


# ----------------------------------------------------------------------------
# Athletes, Teams & Rosters
# ----------------------------------------------------------------------------
class AthleteCreate(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: Optional[str] = Field(None, max_length=160)
    jersey_number: Optional[int] = Field(None, ge=0, le=999)
    position: Optional[str] = Field(None, max_length=80)
    primary_sport_id: Optional[UUID] = None
    division: Optional[str] = Field(None, max_length=80)
    date_of_birth: Optional[date] = None
    medical_clearance: bool = False
    is_eligible: bool = True
    photo_url: Optional[str] = None
    notes: Optional[str] = None


class AthleteUpdate(BaseModel):
    full_name: Optional[str] = Field(None, min_length=2, max_length=120)
    email: Optional[str] = Field(None, max_length=160)
    jersey_number: Optional[int] = Field(None, ge=0, le=999)
    position: Optional[str] = Field(None, max_length=80)
    primary_sport_id: Optional[UUID] = None
    division: Optional[str] = Field(None, max_length=80)
    date_of_birth: Optional[date] = None
    medical_clearance: Optional[bool] = None
    is_eligible: Optional[bool] = None
    photo_url: Optional[str] = None
    notes: Optional[str] = None


class TeamCreate(BaseModel):
    tournament_id: UUID
    sport_id: UUID
    name: str = Field(..., min_length=2, max_length=120)
    short_code: Optional[str] = Field(None, max_length=10)
    division: str = Field("Open", min_length=1, max_length=80)
    coach_id: Optional[UUID] = None
    delegation_id: Optional[UUID] = None
    logo_url: Optional[str] = None
    status: Literal["pending", "active", "disqualified", "withdrawn"] = "active"
    athlete_ids: list[UUID] = Field(default_factory=list)


class TeamUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=120)
    short_code: Optional[str] = Field(None, max_length=10)
    division: Optional[str] = Field(None, min_length=1, max_length=80)
    coach_id: Optional[UUID] = None
    delegation_id: Optional[UUID] = None
    logo_url: Optional[str] = None
    status: Optional[Literal["pending", "active", "disqualified", "withdrawn"]] = None


class RosterAddRequest(BaseModel):
    athlete_id: UUID
    jersey_number: Optional[int] = Field(None, ge=0, le=999)
    role_in_team: str = Field("Player", min_length=1, max_length=60)


# ----------------------------------------------------------------------------
# Venues
# ----------------------------------------------------------------------------
class VenueCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    venue_type: str = Field(..., min_length=2, max_length=80)
    location: str = Field(..., min_length=2, max_length=160)
    capacity: int = Field(100, ge=0, le=200000)
    supported_sports: list[str] = Field(default_factory=list)
    status: Literal["available", "maintenance", "reserved"] = "available"


class VenueUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=120)
    venue_type: Optional[str] = Field(None, min_length=2, max_length=80)
    location: Optional[str] = Field(None, min_length=2, max_length=160)
    capacity: Optional[int] = Field(None, ge=0, le=200000)
    supported_sports: Optional[list[str]] = None
    status: Optional[Literal["available", "maintenance", "reserved"]] = None


# ----------------------------------------------------------------------------
# Matches, Scheduling & Brackets
# ----------------------------------------------------------------------------
class HeatParticipantInput(BaseModel):
    team_id: Optional[UUID] = None
    athlete_id: Optional[UUID] = None
    lane_or_order: Optional[int] = Field(None, ge=1)

    @model_validator(mode="after")
    def require_competitor(self) -> "HeatParticipantInput":
        if not self.team_id and not self.athlete_id:
            raise ValueError("Each participant must provide either team_id or athlete_id")
        return self


class MatchCreate(BaseModel):
    tournament_id: UUID
    sport_id: UUID
    venue_id: Optional[UUID] = None
    division: str = Field("Open", min_length=1, max_length=80)
    match_format: MatchFormat = MatchFormat.HEAD_TO_HEAD
    round_number: int = Field(1, ge=1)
    match_number: int = Field(1, ge=1)
    bracket_slot: Optional[str] = Field(None, max_length=40)
    team_a_id: Optional[UUID] = None
    team_b_id: Optional[UUID] = None
    participants: list[HeatParticipantInput] = Field(default_factory=list)
    scheduled_start: datetime
    scheduled_end: datetime
    notes: Optional[str] = None

    @model_validator(mode="after")
    def validate_schedule_and_sides(self) -> "MatchCreate":
        if self.scheduled_end <= self.scheduled_start:
            raise ValueError("scheduled_end must be after scheduled_start")
        if self.team_a_id and self.team_b_id and self.team_a_id == self.team_b_id:
            raise ValueError("team_a_id and team_b_id must be different teams")
        return self


class MatchUpdate(BaseModel):
    venue_id: Optional[UUID] = None
    scheduled_start: Optional[datetime] = None
    scheduled_end: Optional[datetime] = None
    status: Optional[MatchStatus] = None
    bracket_slot: Optional[str] = Field(None, max_length=40)
    notes: Optional[str] = None


class ConflictCheckRequest(BaseModel):
    tournament_id: Optional[UUID] = None
    venue_id: Optional[UUID] = None
    scheduled_start: datetime
    scheduled_end: datetime
    team_ids: list[UUID] = Field(default_factory=list)
    athlete_ids: list[UUID] = Field(default_factory=list)
    exclude_match_id: Optional[UUID] = None

    @model_validator(mode="after")
    def validate_range(self) -> "ConflictCheckRequest":
        if self.scheduled_end <= self.scheduled_start:
            raise ValueError("scheduled_end must be after scheduled_start")
        return self


class RoundRobinGenerateRequest(BaseModel):
    tournament_id: UUID
    sport_id: UUID
    division: str = Field("Open", min_length=1, max_length=80)
    team_ids: list[UUID] = Field(..., min_length=2)
    venue_ids: list[UUID] = Field(..., min_length=1)
    start_time: datetime
    match_duration_minutes: int = Field(60, ge=10, le=480)
    buffer_minutes: int = Field(15, ge=0, le=240)
    double_round_robin: bool = False


class EliminationGenerateRequest(BaseModel):
    tournament_id: UUID
    sport_id: UUID
    division: str = Field("Open", min_length=1, max_length=80)
    team_ids: list[UUID] = Field(..., min_length=2)
    venue_ids: list[UUID] = Field(..., min_length=1)
    start_time: datetime
    match_duration_minutes: int = Field(60, ge=10, le=480)
    buffer_minutes: int = Field(15, ge=0, le=240)


class HeatGenerateRequest(BaseModel):
    tournament_id: UUID
    sport_id: UUID
    division: str = Field("Open", min_length=1, max_length=80)
    venue_id: UUID
    start_time: datetime
    heat_duration_minutes: int = Field(30, ge=5, le=240)
    buffer_minutes: int = Field(10, ge=0, le=120)
    lanes_per_heat: int = Field(8, ge=2, le=32)
    athlete_ids: list[UUID] = Field(default_factory=list)
    team_ids: list[UUID] = Field(default_factory=list)

    @model_validator(mode="after")
    def require_entrants(self) -> "HeatGenerateRequest":
        if len(self.athlete_ids) + len(self.team_ids) < 2:
            raise ValueError("Provide at least 2 athletes or teams to generate heats")
        return self


# ----------------------------------------------------------------------------
# Dynamic JSONB Score Submission Payloads
# ----------------------------------------------------------------------------
class SetScoreInput(BaseModel):
    set_number: int = Field(..., ge=1)
    a: int = Field(..., ge=0)
    b: int = Field(..., ge=0)


class RoundScoreInput(BaseModel):
    round: int = Field(..., ge=1)
    a: float = Field(..., ge=0)
    b: float = Field(..., ge=0)


class RaceOrJudgedEntryInput(BaseModel):
    participant_id: Optional[UUID] = None
    team_id: Optional[UUID] = None
    athlete_id: Optional[UUID] = None
    name: Optional[str] = None
    lane: Optional[int] = Field(None, ge=1)
    time_seconds: Optional[float] = Field(None, gt=0)
    time_str: Optional[str] = None
    distance_meters: Optional[float] = Field(None, ge=0)
    attempts: Optional[list[Optional[float]]] = None
    criteria_scores: Optional[dict[str, float]] = None
    judge_scores: Optional[list[float]] = None
    raw_score: Optional[float] = Field(None, ge=0)
    deductions: float = Field(0.0, ge=0)
    status: Literal["registered", "finished", "dns", "dnf", "dq"] = "finished"


class MapScoreInput(BaseModel):
    map_number: int = Field(..., ge=1)
    a: int = Field(..., ge=0)
    b: int = Field(..., ge=0)
    duration: Optional[str] = None
    notes: Optional[str] = None


class ScorePayload(BaseModel):
    # Points sports
    team_a_periods: Optional[list[int]] = None
    team_b_periods: Optional[list[int]] = None
    team_a_total: Optional[int] = Field(None, ge=0)
    team_b_total: Optional[int] = Field(None, ge=0)

    # Sets sports
    sets: Optional[list[SetScoreInput]] = None

    # Combat rounds sports
    rounds: Optional[list[RoundScoreInput]] = None
    decision: Optional[str] = None

    # Timed, measured, or judged entries
    entries: Optional[list[RaceOrJudgedEntryInput]] = None

    # Match points (Chess & Esports)
    result: Optional[str] = None
    a_points: Optional[float] = Field(None, ge=0)
    b_points: Optional[float] = Field(None, ge=0)
    maps: Optional[list[MapScoreInput]] = None
    a_maps_won: Optional[int] = Field(None, ge=0)
    b_maps_won: Optional[int] = Field(None, ge=0)

    # Optional overrides / metadata
    winner_side: Optional[Literal["team_a", "team_b", "draw"]] = None
    forfeit_winner_side: Optional[Literal["team_a", "team_b"]] = None
    notes: Optional[str] = None

    @field_validator("team_a_periods", "team_b_periods")
    @classmethod
    def check_non_negative_periods(cls, v: Optional[list[int]]) -> Optional[list[int]]:
        if v is not None and any(x < 0 for x in v):
            raise ValueError("Period scores must be non-negative integers")
        return v


class ScoreSubmissionRequest(BaseModel):
    finalize: bool = False
    payload: ScorePayload


# ----------------------------------------------------------------------------
# Equipment & Announcements
# ----------------------------------------------------------------------------
class EquipmentCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    sport_id: Optional[UUID] = None
    category: str = Field("General", min_length=1, max_length=60)
    total_quantity: int = Field(1, ge=0, le=10000)
    available_quantity: Optional[int] = Field(None, ge=0, le=10000)
    condition: Literal["new", "good", "fair", "damaged", "retired"] = "good"
    notes: Optional[str] = None

    @model_validator(mode="after")
    def default_available(self) -> "EquipmentCreate":
        if self.available_quantity is None:
            self.available_quantity = self.total_quantity
        if self.available_quantity > self.total_quantity:
            raise ValueError("available_quantity cannot exceed total_quantity")
        return self


class EquipmentActionRequest(BaseModel):
    quantity: int = Field(1, ge=1, le=10000)
    team_id: Optional[UUID] = None
    borrower_name: Optional[str] = Field(None, max_length=120)
    notes: Optional[str] = Field(None, max_length=300)


class AnnouncementCreate(BaseModel):
    tournament_id: Optional[UUID] = None
    title: str = Field(..., min_length=3, max_length=160)
    body: str = Field(..., min_length=3, max_length=4000)
    priority: Literal["normal", "important", "urgent"] = "normal"
    target_role: Literal["all", "admin", "coach", "scorekeeper", "athlete"] = "all"
    is_pinned: bool = False


# ----------------------------------------------------------------------------
# School Palaro Delegations, Tiers & Overall Point Tabulation
# ----------------------------------------------------------------------------
class DelegationCreate(BaseModel):
    tournament_id: Optional[UUID] = None
    name: str = Field(..., min_length=2, max_length=100)
    short_code: str = Field(..., min_length=1, max_length=10)
    color_hex: str = Field("#2563eb", min_length=4, max_length=20)
    display_order: int = Field(1, ge=1, le=100)


class PalaroEventCreate(BaseModel):
    tournament_id: Optional[UUID] = None
    sport_id: Optional[UUID] = None
    name: str = Field(..., min_length=2, max_length=140)
    event_tier: Literal["major", "minor", "swimming"] = "major"
    point_scale: Optional[dict[str, float]] = None
    event_order: Optional[int] = Field(None, ge=1)
    status: Literal["upcoming", "live", "completed"] = "upcoming"


class PalaroPlacementEntry(BaseModel):
    delegation_id: UUID
    placement: Optional[Literal["champion", "first", "second", "third", "custom"]] = None
    points: Optional[float] = Field(None, ge=0, le=10000)
    notes: Optional[str] = Field(None, max_length=240)


class PalaroScoresUpsertRequest(BaseModel):
    status: Literal["upcoming", "live", "completed"] = "completed"
    entries: list[PalaroPlacementEntry] = Field(..., min_length=1)
