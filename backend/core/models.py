"""Domain models for journeys, observations, traveller profiles, risk, and alerts."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum
from typing import Optional


class DataSourceKind(str, Enum):
    """Origin of a train or corridor observation."""

    LIVE_FEED = "LIVE_FEED"
    SIMULATION_REPLAY = "SIMULATION_REPLAY"
    ESTIMATED_CORRIDOR = "ESTIMATED_CORRIDOR"
    WHAT_IF_SIMULATION = "WHAT_IF_SIMULATION"
    USER_INPUT = "USER_INPUT"


class FreshnessLabel(str, Enum):
    """Explicit freshness classification displayed on every metric."""

    LIVE = "Live"
    ESTIMATED = "Estimated"
    STALE = "Stale"


class RiskState(str, Enum):
    """Four-state connection risk classification from the Dhundh spec."""

    CALM = "CALM"
    WATCH = "WATCH"
    ACT = "ACT"
    UNKNOWN = "UNKNOWN"


class StationLayout(str, Enum):
    """Station layout complexity affecting platform-to-platform transfer."""

    SMALL_SINGLE_OVERBRIDGE = "small_overbridge"
    MAJOR_JUNCTION_OVERBRIDGE = "major_junction_overbridge"
    SUBWAY_ESCALATOR = "subway_escalator"
    TERMINAL_CONCOURSE = "terminal_concourse"


class FogSeverity(str, Enum):
    """Corridor fog severity derived from upstream train delays."""

    CLEAR = "CLEAR"
    MODERATE = "MODERATE_FOG"
    DENSE = "DENSE_FOG"
    SEVERE = "SEVERE_FOG"


@dataclass(frozen=True)
class TravellerProfile:
    """Passenger mobility and notification preferences affecting transfer & alert policy."""

    elderly: bool = False
    luggage_count: int = 0
    heavy_luggage: bool = False
    wheelchair: bool = False
    walking_speed: str = "normal"  # "slow" | "normal" | "brisk"
    alert_tone: str = "standard"  # "gentle" | "standard" | "early"
    language: str = "en"  # "en" | "hi"
    early_threshold_enabled: bool = True
    custom_act_threshold: Optional[float] = None
    sns_sms: Optional[str] = None
    sns_email: Optional[str] = None
    sns_push_enabled: bool = True

    @property
    def has_luggage(self) -> bool:
        return self.heavy_luggage or self.luggage_count > 0


@dataclass(frozen=True)
class TrainLeg:
    """Scheduled leg details for either Leg 1 (inbound) or Leg 2 (connecting)."""

    train_number: str
    train_name: str
    origin_station: str
    destination_station: str
    scheduled_departure: datetime
    scheduled_arrival: datetime
    platform: Optional[str] = None
    platform_verified: bool = False


@dataclass(frozen=True)
class Journey:
    """A two-leg passenger journey monitored through a transfer junction."""

    journey_id: str
    title: str
    leg1: TrainLeg
    leg2: TrainLeg
    junction_station: str
    station_layout: StationLayout = StationLayout.MAJOR_JUNCTION_OVERBRIDGE
    boarding_cutoff_minutes: int = 3
    traveller: TravellerProfile = field(default_factory=TravellerProfile)
    armed: bool = False
    status: str = "DRAFT"  # "DRAFT" | "ARMED" | "COMPLETED" | "CANCELLED"
    corridor_id: str = "NORTH_FOG_CORRIDOR"
    created_at: Optional[datetime] = None
    owner_id: Optional[str] = None


@dataclass(frozen=True)
class TrainObservation:
    """Timestamped delay and platform observation for a train."""

    train_number: str
    observed_at: datetime
    delay_minutes: float
    source: DataSourceKind
    source_name: str
    platform: Optional[str] = None
    platform_verified: bool = False
    note: str = ""


@dataclass(frozen=True)
class CorridorTrainObservation:
    """Delay snapshot for another train running ahead on the same fog corridor."""

    train_number: str
    train_name: str
    corridor_id: str
    delay_minutes: float
    observed_at: datetime
    source: DataSourceKind
    distance_ahead_km: float = 40.0


@dataclass(frozen=True)
class CandidateTrain:
    """Potential alternative connecting service from the junction to destination."""

    train_number: str
    train_name: str
    origin_station: str
    destination_station: str
    scheduled_departure: datetime
    scheduled_arrival: datetime
    estimated_delay_minutes: float = 0.0
    boarding_cutoff_minutes: int = 3
    platform: Optional[str] = None
    platform_verified: bool = False
    source: DataSourceKind = DataSourceKind.SIMULATION_REPLAY


@dataclass(frozen=True)
class TransferEstimate:
    """Traveller- and station-aware platform transfer duration distribution."""

    min_minutes: float
    mode_minutes: float
    max_minutes: float
    same_platform: bool
    platform_verified: bool
    from_platform: Optional[str]
    to_platform: Optional[str]
    factors: tuple[str, ...]


@dataclass(frozen=True)
class FogCorridorAnalysis:
    """Corridor fog assessment derived from upstream trains and observation age."""

    corridor_id: str
    severity: FogSeverity
    trains_analysed: int
    severe_delay_count: int
    mean_corridor_delay_minutes: float
    drift_per_minute: float
    uncertainty_multiplier: float
    source: DataSourceKind
    is_simulated: bool
    summary: str
    factors: tuple[str, ...]


@dataclass(frozen=True)
class FreshnessAssessment:
    """Freshness and source provenance for an observation at evaluation time."""

    label: FreshnessLabel
    age_minutes: float
    source: DataSourceKind
    source_name: str
    is_simulated: bool
    is_stale: bool
    uncertainty_spread_minutes: float


@dataclass(frozen=True)
class RankedAlternative:
    """Alternative train scored by catch probability, wait time, and arrival."""

    train_number: str
    train_name: str
    scheduled_departure: datetime
    expected_departure: datetime
    scheduled_arrival: datetime
    expected_arrival: datetime
    catch_probability: float
    wait_minutes: float
    platform: Optional[str]
    platform_verified: bool
    platform_display: str
    score: float
    rank: int
    explanation: str
    source: DataSourceKind
    is_simulated: bool


@dataclass(frozen=True)
class AlertDecision:
    """Cost-based and hysteresis-guarded alert decision."""

    should_notify: bool
    reason: str
    state: RiskState
    expected_miss_cost: float
    false_alarm_cost: float
    cost_ratio: float
    lead_time_minutes: float
    has_action_lead_time: bool
    dedup_key: str
    tone: str
    act_threshold_used: float = 0.50
    threshold_explanation: str = "Default PPT threshold (>50% ACT)"


@dataclass(frozen=True)
class RiskAssessment:
    """Complete output of the 2,000-sample Monte Carlo connection risk engine."""

    journey_id: str
    evaluated_at: datetime
    state: RiskState
    p_miss: float
    sample_count: int
    scheduled_buffer_minutes: float
    expected_margin_minutes: float
    margin_p10_minutes: float
    margin_p50_minutes: float
    margin_p90_minutes: float
    saved_by_leg2_delay_pct: float
    leg1_expected_delay_minutes: float
    leg2_expected_delay_minutes: float
    leg1_freshness: FreshnessAssessment
    leg2_freshness: Optional[FreshnessAssessment]
    transfer: TransferEstimate
    fog: FogCorridorAnalysis
    alert_decision: AlertDecision
    alternatives: tuple[RankedAlternative, ...]
    why_factors: tuple[str, ...]
    headline: str
    is_simulated: bool
    data_label: str
