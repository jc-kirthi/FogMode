"""Core domain models and connection risk engine for Dhundh - Fog Mode."""

from .alert_policy import (
    CALM_MAX_P_MISS,
    HYSTERESIS_JUMP_THRESHOLD,
    PreviousAlertSnapshot,
    classify_risk_state,
    evaluate_alert_policy,
    resolve_act_threshold,
)
from .alternatives import rank_alternative_trains
from .explanation import build_decision_explanation, build_decision_explanation_from_dict
from .fog import analyse_fog_corridor, apply_fog_override
from .freshness import (
    LIVE_MAX_AGE_MINUTES,
    STALE_MIN_AGE_MINUTES,
    assess_freshness,
    format_source_badge,
)
from .models import (
    AlertDecision,
    CandidateTrain,
    CorridorTrainObservation,
    DataSourceKind,
    FogCorridorAnalysis,
    FogSeverity,
    FreshnessAssessment,
    FreshnessLabel,
    Journey,
    RankedAlternative,
    RiskAssessment,
    RiskState,
    StationLayout,
    TrainLeg,
    TrainObservation,
    TransferEstimate,
    TravellerProfile,
)
from .risk_engine import (
    MONTE_CARLO_SAMPLES,
    evaluate_connection_risk,
    run_what_if_simulation,
)
from .transfer import estimate_transfer_time

__all__ = [
    "AlertDecision",
    "CALM_MAX_P_MISS",
    "CandidateTrain",
    "CorridorTrainObservation",
    "DataSourceKind",
    "FogCorridorAnalysis",
    "FogSeverity",
    "FreshnessAssessment",
    "FreshnessLabel",
    "HYSTERESIS_JUMP_THRESHOLD",
    "Journey",
    "LIVE_MAX_AGE_MINUTES",
    "MONTE_CARLO_SAMPLES",
    "PreviousAlertSnapshot",
    "RankedAlternative",
    "RiskAssessment",
    "RiskState",
    "STALE_MIN_AGE_MINUTES",
    "StationLayout",
    "TrainLeg",
    "TrainObservation",
    "TransferEstimate",
    "TravellerProfile",
    "analyse_fog_corridor",
    "apply_fog_override",
    "assess_freshness",
    "build_decision_explanation",
    "build_decision_explanation_from_dict",
    "classify_risk_state",
    "estimate_transfer_time",
    "evaluate_alert_policy",
    "evaluate_connection_risk",
    "format_source_badge",
    "rank_alternative_trains",
    "resolve_act_threshold",
    "run_what_if_simulation",
]
