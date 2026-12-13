"""Pydantic v2 request and response schemas for the Sports Management System."""

from __future__ import annotations

from datetime import date, datetime
from enum import Enum
from typing import Any, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator


class UserRole(str, Enum):
    ADMIN = "admin"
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
    sport_code: Optional[str] = Field(None, max_length=24)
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
    description: Optional[str] = Field(None, max_length=600)
    is_active: bool = True

    @model_validator(mode="after")
    def validate_player_bounds(self) -> "SportCreate":
        if self.max_players < self.min_players:
            raise ValueError("max_players must be greater than or equal to min_players")
        return self


class SportUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=100)
    sport_code: Optional[str] = Field(None, max_length=24)
    category: Optional[SportCategory] = None
    participant_type: Optional[ParticipantType] = None
    scoring_type: Optional[ScoringType] = None
    min_players: Optional[int] = Field(None, ge=1, le=100)
    max_players: Optional[int] = Field(None, ge=1, le=100)
    divisions: Optional[list[str]] = None
    rules_config: Optional[dict[str, Any]] = None
    event_tier: Optional[Literal["major", "minor", "swimming"]] = None
    point_scale: Optional[dict[str, float]] = None
    description: Optional[str] = Field(None, max_length=600)
    is_active: Optional[bool] = None


class EventTeamInput(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    short_code: Optional[str] = Field(None, max_length=10)
    color_hex: Optional[str] = Field("#113b67", max_length=16)
    manager_name: Optional[str] = Field(None, max_length=120)
    division: Optional[str] = Field(None, max_length=80)


class TournamentCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    season: str = Field("2026", min_length=2, max_length=30)
    sport_id: Optional[UUID] = None
    included_sport_ids: list[UUID] = Field(default_factory=list)
    event_teams: list[EventTeamInput] = Field(default_factory=list)
    category_name: Optional[str] = Field(None, max_length=80)
    format: str = "MIXED"
    start_date: date
    end_date: date
    status: Literal["upcoming", "active", "completed", "archived"] = "active"
    description: Optional[str] = None

    @field_validator("format")
    @classmethod
    def normalize_format(cls, v: str) -> str:
        val = v.strip().upper()
        if val not in {"ROUND_ROBIN", "KNOCKOUT", "HEAT_RACE", "MIXED"}:
            raise ValueError("format must be ROUND_ROBIN, KNOCKOUT, HEAT_RACE, or MIXED")
        return val

    @model_validator(mode="after")
    def validate_dates(self) -> "TournamentCreate":
        if self.end_date < self.start_date:
            raise ValueError("end_date must be on or after start_date")
        return self


class TournamentUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=150)
    season: Optional[str] = Field(None, min_length=2, max_length=30)
    sport_id: Optional[UUID] = None
    included_sport_ids: Optional[list[UUID]] = None
    event_teams: Optional[list[EventTeamInput]] = None
    category_name: Optional[str] = Field(None, max_length=80)
    format: Optional[str] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    status: Optional[Literal["upcoming", "active", "completed", "archived"]] = None
    description: Optional[str] = None

    @field_validator("format")
    @classmethod
    def normalize_format(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        val = v.strip().upper()
        if val not in {"ROUND_ROBIN", "KNOCKOUT", "HEAT_RACE", "MIXED"}:
            raise ValueError("format must be ROUND_ROBIN, KNOCKOUT, HEAT_RACE, or MIXED")
        return val


# ----------------------------------------------------------------------------
# Athletes, Teams & Rosters
# ----------------------------------------------------------------------------
class AthleteCreate(BaseModel):
    player_number: Optional[str] = Field(None, max_length=32)
    full_name: str = Field(..., min_length=2, max_length=120)
    email: Optional[str] = Field(None, max_length=160)
    gender: Literal["Male", "Female", "Other", "Open"] = "Open"
    jersey_number: Optional[int] = Field(None, ge=0, le=999)
    position: Optional[str] = Field(None, max_length=80)
    primary_sport_id: Optional[UUID] = None
    division: Optional[str] = Field(None, max_length=80)
    date_of_birth: Optional[date] = None
    medical_clearance: bool = False
    is_eligible: bool = True
    status: str = "ACTIVE"
    photo_url: Optional[str] = None
    notes: Optional[str] = None

    @field_validator("status")
    @classmethod
    def normalize_status(cls, v: str) -> str:
        val = v.strip().upper()
        if val not in {"ACTIVE", "INACTIVE"}:
            raise ValueError("status must be ACTIVE or INACTIVE")
        return val


class AthleteUpdate(BaseModel):
    player_number: Optional[str] = Field(None, max_length=32)
    full_name: Optional[str] = Field(None, min_length=2, max_length=120)
    email: Optional[str] = Field(None, max_length=160)
    gender: Optional[Literal["Male", "Female", "Other", "Open"]] = None
    jersey_number: Optional[int] = Field(None, ge=0, le=999)
    position: Optional[str] = Field(None, max_length=80)
    primary_sport_id: Optional[UUID] = None
    division: Optional[str] = Field(None, max_length=80)
    date_of_birth: Optional[date] = None
    medical_clearance: Optional[bool] = None
    is_eligible: Optional[bool] = None
    status: Optional[str] = None
    photo_url: Optional[str] = None
    notes: Optional[str] = None

    @field_validator("status")
    @classmethod
    def normalize_status(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        val = v.strip().upper()
        if val not in {"ACTIVE", "INACTIVE"}:
            raise ValueError("status must be ACTIVE or INACTIVE")
        return val


class TeamCreate(BaseModel):
    tournament_id: UUID
    sport_id: UUID
    name: str = Field(..., min_length=2, max_length=120)
    short_code: Optional[str] = Field(None, max_length=10)
    division: str = Field("Open", min_length=1, max_length=80)
    color_hex: Optional[str] = Field("#113b67", max_length=16)
    manager_name: Optional[str] = Field(None, max_length=120)
    captain_player_id: Optional[UUID] = None
    logo_url: Optional[str] = None
    status: Literal["pending", "active", "disqualified", "withdrawn"] = "active"
    athlete_ids: list[UUID] = Field(default_factory=list)


class TeamUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=120)
    short_code: Optional[str] = Field(None, max_length=10)
    division: Optional[str] = Field(None, min_length=1, max_length=80)
    color_hex: Optional[str] = Field(None, max_length=16)
    manager_name: Optional[str] = Field(None, max_length=120)
    captain_player_id: Optional[UUID] = None
    logo_url: Optional[str] = None
    status: Optional[Literal["pending", "active", "disqualified", "withdrawn"]] = None


class RosterAddRequest(BaseModel):
    athlete_id: UUID
    jersey_number: Optional[int] = Field(None, ge=0, le=999)
    role_in_team: str = Field("Player", min_length=1, max_length=60)


class RosterUpdateRequest(BaseModel):
    jersey_number: Optional[int] = Field(None, ge=0, le=999)
    role_in_team: Optional[str] = Field(None, min_length=1, max_length=60)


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
    skip_roster_check: bool = False

    @model_validator(mode="after")
    def validate_schedule_and_sides(self) -> "MatchCreate":
        if self.scheduled_end <= self.scheduled_start:
            raise ValueError("scheduled_end must be after scheduled_start")
        if self.team_a_id and self.team_b_id and self.team_a_id == self.team_b_id:
            raise ValueError("team_a_id and team_b_id must be different teams")
        return self


class MatchUpdate(BaseModel):
    venue_id: Optional[UUID] = None
    division: Optional[str] = Field(None, min_length=1, max_length=80)
    match_format: Optional[MatchFormat] = None
    round_number: Optional[int] = Field(None, ge=1)
    match_number: Optional[int] = Field(None, ge=1)
    team_a_id: Optional[UUID] = None
    team_b_id: Optional[UUID] = None
    scheduled_start: Optional[datetime] = None
    scheduled_end: Optional[datetime] = None
    status: Optional[MatchStatus] = None
    bracket_slot: Optional[str] = Field(None, max_length=40)
    notes: Optional[str] = None
    skip_roster_check: bool = False

    @model_validator(mode="after")
    def validate_sides_and_times(self) -> "MatchUpdate":
        if self.scheduled_start and self.scheduled_end and self.scheduled_end <= self.scheduled_start:
            raise ValueError("scheduled_end must be after scheduled_start")
        if self.team_a_id and self.team_b_id and self.team_a_id == self.team_b_id:
            raise ValueError("team_a_id and team_b_id must be different teams")
        return self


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
    venue_ids: list[UUID] = Field(default_factory=list)
    start_time: datetime
    match_duration_minutes: int = Field(60, ge=10, le=480)
    buffer_minutes: int = Field(15, ge=0, le=240)
    double_round_robin: bool = False
    skip_roster_check: bool = False
    clear_existing: bool = False


class EliminationGenerateRequest(BaseModel):
    tournament_id: UUID
    sport_id: UUID
    division: str = Field("Open", min_length=1, max_length=80)
    team_ids: list[UUID] = Field(..., min_length=2)
    venue_ids: list[UUID] = Field(default_factory=list)
    start_time: datetime
    match_duration_minutes: int = Field(60, ge=10, le=480)
    buffer_minutes: int = Field(15, ge=0, le=240)
    skip_roster_check: bool = False
    clear_existing: bool = False


class HeatGenerateRequest(BaseModel):
    tournament_id: UUID
    sport_id: UUID
    division: str = Field("Open", min_length=1, max_length=80)
    venue_id: Optional[UUID] = None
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
    correction_reason: Optional[str] = Field(None, max_length=500)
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


class EquipmentUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=120)
    sport_id: Optional[UUID] = None
    category: Optional[str] = Field(None, min_length=1, max_length=60)
    total_quantity: Optional[int] = Field(None, ge=0, le=10000)
    available_quantity: Optional[int] = Field(None, ge=0, le=10000)
    condition: Optional[Literal["new", "good", "fair", "damaged", "retired"]] = None
    status: Optional[Literal["available", "checked_out", "maintenance"]] = None
    notes: Optional[str] = None


class EquipmentActionRequest(BaseModel):
    quantity: int = Field(1, ge=1, le=10000)
    team_id: Optional[UUID] = None
    borrower_name: Optional[str] = Field(None, max_length=120)
    notes: Optional[str] = Field(None, max_length=300)


class AnnouncementCreate(BaseModel):
    tournament_id: Optional[UUID] = None
    sport_id: Optional[UUID] = None
    category: Literal["general", "schedule", "alert"] = "general"
    title: str = Field(..., min_length=3, max_length=160)
    body: str = Field(..., min_length=3, max_length=4000)
    venue_name: Optional[str] = Field(None, max_length=160)
    event_datetime: Optional[datetime] = None
    priority: Literal["normal", "important", "urgent"] = "normal"
    target_role: Literal["all", "admin", "scorekeeper", "athlete"] = "all"
    is_pinned: bool = False


class AnnouncementUpdate(BaseModel):
    tournament_id: Optional[UUID] = None
    sport_id: Optional[UUID] = None
    category: Optional[Literal["general", "schedule", "alert"]] = None
    title: Optional[str] = Field(None, min_length=3, max_length=160)
    body: Optional[str] = Field(None, min_length=3, max_length=4000)
    venue_name: Optional[str] = Field(None, max_length=160)
    event_datetime: Optional[datetime] = None
    priority: Optional[Literal["normal", "important", "urgent"]] = None
    target_role: Optional[Literal["all", "admin", "scorekeeper", "athlete"]] = None
    is_pinned: Optional[bool] = None


# ----------------------------------------------------------------------------
# Auth Resolution, Admin User Management & Editable Login Page Settings
# ----------------------------------------------------------------------------
class LoginResolveRequest(BaseModel):
    identifier: str = Field(..., min_length=1, max_length=160)


class AdminUserCreate(BaseModel):
    username: str = Field(..., min_length=2, max_length=32, pattern=r"^[a-zA-Z0-9_.-]{2,32}$")
    email: Optional[str] = Field(None, max_length=160)
    password: str = Field(..., min_length=6, max_length=128)
    full_name: str = Field(..., min_length=2, max_length=120)
    role: UserRole = UserRole.ATHLETE


class AdminUserUpdate(BaseModel):
    username: Optional[str] = Field(None, min_length=2, max_length=32, pattern=r"^[a-zA-Z0-9_.-]{2,32}$")
    full_name: Optional[str] = Field(None, min_length=2, max_length=120)
    role: Optional[UserRole] = None
    is_active: Optional[bool] = None
    new_password: Optional[str] = Field(None, min_length=6, max_length=128)


class LoginSettingsUpdate(BaseModel):
    brand_name: Optional[str] = Field(None, min_length=1, max_length=60)
    hero_title: Optional[str] = Field(None, min_length=1, max_length=160)
    hero_description: Optional[str] = Field(None, min_length=1, max_length=800)
    feature_1_title: Optional[str] = Field(None, max_length=140)
    feature_1_body: Optional[str] = Field(None, max_length=400)
    feature_2_title: Optional[str] = Field(None, max_length=140)
    feature_2_body: Optional[str] = Field(None, max_length=400)
    feature_3_title: Optional[str] = Field(None, max_length=140)
    feature_3_body: Optional[str] = Field(None, max_length=400)
    hero_footer: Optional[str] = Field(None, max_length=240)
    form_title: Optional[str] = Field(None, min_length=1, max_length=120)
    form_subtitle: Optional[str] = Field(None, max_length=240)
    register_title: Optional[str] = Field(None, max_length=140)
    register_description: Optional[str] = Field(None, max_length=500)


# ----------------------------------------------------------------------------
# Registrations, Attendance, Player Stats & Batch Schedule Queue
# ----------------------------------------------------------------------------


class RegistrationCreate(BaseModel):
    tournament_id: UUID
    team_id: UUID
    notes: Optional[str] = Field(None, max_length=400)


class RegistrationReviewRequest(BaseModel):
    status: str
    notes: Optional[str] = Field(None, max_length=400)

    @field_validator("status")
    @classmethod
    def normalize_status(cls, v: str) -> str:
        val = v.strip().upper()
        if val not in {"PENDING", "APPROVED", "REJECTED"}:
            raise ValueError("status must be PENDING, APPROVED, or REJECTED")
        return val


class AttendanceEntryInput(BaseModel):
    player_id: Optional[UUID] = None
    athlete_id: Optional[UUID] = None
    team_id: Optional[UUID] = None
    status: str = "PRESENT"
    notes: Optional[str] = Field(None, max_length=240)
    remarks: Optional[str] = Field(None, max_length=240)

    @field_validator("status")
    @classmethod
    def normalize_status(cls, v: str) -> str:
        val = v.strip().upper()
        if val not in {"PRESENT", "ABSENT", "EXCUSED"}:
            raise ValueError("status must be PRESENT, ABSENT, or EXCUSED")
        return val

    @model_validator(mode="after")
    def normalize_player_ref(self) -> "AttendanceEntryInput":
        resolved = self.player_id or self.athlete_id
        if not resolved:
            raise ValueError("Either player_id or athlete_id is required")
        self.player_id = resolved
        if self.remarks and not self.notes:
            self.notes = self.remarks
        return self


class AttendanceBulkRequest(BaseModel):
    entries: list[AttendanceEntryInput] = Field(..., min_length=1)


class PlayerStatEntryInput(BaseModel):
    player_id: Optional[UUID] = None
    athlete_id: Optional[UUID] = None
    team_id: Optional[UUID] = None
    points: int = Field(0, ge=0, le=500)
    assists: int = Field(0, ge=0, le=200)
    fouls: int = Field(0, ge=0, le=100)
    minutes_played: int = Field(0, ge=0, le=300)
    extra_stats: dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="after")
    def normalize_player_ref(self) -> "PlayerStatEntryInput":
        resolved = self.player_id or self.athlete_id
        if not resolved:
            raise ValueError("Either player_id or athlete_id is required")
        self.player_id = resolved
        return self


class PlayerStatBulkRequest(BaseModel):
    entries: list[PlayerStatEntryInput] = Field(..., min_length=1)


class MatchBatchCreate(BaseModel):
    matches: list[MatchCreate] = Field(..., min_length=1, max_length=60)
