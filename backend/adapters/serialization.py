"""Shared JSON serialization helpers for DynamoDB items and local SQLite runtime."""

from __future__ import annotations

from dataclasses import asdict
from datetime import datetime
from enum import Enum
from typing import Any, Optional

from backend.core import (
    CandidateTrain,
    CorridorTrainObservation,
    DataSourceKind,
    Journey,
    PreviousAlertSnapshot,
    RiskAssessment,
    RiskState,
    StationLayout,
    TrainLeg,
    TrainObservation,
    TravellerProfile,
)


def to_json_compatible(obj: Any) -> Any:
    """Recursively convert dataclasses, datetimes, and enums to JSON-safe dicts/lists."""
    if isinstance(obj, Enum):
        return obj.value
    if isinstance(obj, datetime):
        return obj.isoformat()
    if hasattr(obj, "__dataclass_fields__"):
        return {k: to_json_compatible(v) for k, v in asdict(obj).items()}
    if isinstance(obj, dict):
        return {str(k): to_json_compatible(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [to_json_compatible(v) for v in obj]
    return obj


def journey_to_dict(journey: Journey) -> dict[str, Any]:
    return to_json_compatible(journey)


def journey_from_dict(data: dict[str, Any]) -> Journey:
    leg1_raw = data["leg1"]
    leg2_raw = data["leg2"]
    trav_raw = data.get("traveller") or {}
    return Journey(
        journey_id=data["journey_id"],
        title=data["title"],
        leg1=TrainLeg(
            train_number=leg1_raw["train_number"],
            train_name=leg1_raw["train_name"],
            origin_station=leg1_raw["origin_station"],
            destination_station=leg1_raw["destination_station"],
            scheduled_departure=datetime.fromisoformat(leg1_raw["scheduled_departure"]),
            scheduled_arrival=datetime.fromisoformat(leg1_raw["scheduled_arrival"]),
            platform=leg1_raw.get("platform"),
            platform_verified=bool(leg1_raw.get("platform_verified", False)),
        ),
        leg2=TrainLeg(
            train_number=leg2_raw["train_number"],
            train_name=leg2_raw["train_name"],
            origin_station=leg2_raw["origin_station"],
            destination_station=leg2_raw["destination_station"],
            scheduled_departure=datetime.fromisoformat(leg2_raw["scheduled_departure"]),
            scheduled_arrival=datetime.fromisoformat(leg2_raw["scheduled_arrival"]),
            platform=leg2_raw.get("platform"),
            platform_verified=bool(leg2_raw.get("platform_verified", False)),
        ),
        junction_station=data["junction_station"],
        station_layout=StationLayout(
            data.get("station_layout", StationLayout.MAJOR_JUNCTION_OVERBRIDGE.value)
        ),
        boarding_cutoff_minutes=int(data.get("boarding_cutoff_minutes", 3)),
        traveller=TravellerProfile(
            elderly=bool(trav_raw.get("elderly", False)),
            luggage_count=int(trav_raw.get("luggage_count", 0)),
            heavy_luggage=bool(trav_raw.get("heavy_luggage", False)),
            wheelchair=bool(trav_raw.get("wheelchair", False)),
            walking_speed=str(trav_raw.get("walking_speed", "normal")),
            alert_tone=str(trav_raw.get("alert_tone", "standard")),
            language=str(trav_raw.get("language", "en")),
            early_threshold_enabled=bool(trav_raw.get("early_threshold_enabled", True)),
            custom_act_threshold=trav_raw.get("custom_act_threshold"),
            sns_sms=trav_raw.get("sns_sms"),
            sns_email=trav_raw.get("sns_email"),
            sns_push_enabled=bool(trav_raw.get("sns_push_enabled", True)),
        ),
        armed=bool(data.get("armed", False)),
        status=str(data.get("status", "DRAFT")),
        corridor_id=str(data.get("corridor_id", "NORTH_FOG_CORRIDOR")),
        created_at=(
            datetime.fromisoformat(data["created_at"])
            if data.get("created_at")
            else None
        ),
        owner_id=data.get("owner_id"),
    )


def observation_to_dict(obs: TrainObservation) -> dict[str, Any]:
    return to_json_compatible(obs)


def observation_from_dict(data: dict[str, Any]) -> TrainObservation:
    return TrainObservation(
        train_number=data["train_number"],
        observed_at=datetime.fromisoformat(data["observed_at"]),
        delay_minutes=float(data["delay_minutes"]),
        source=DataSourceKind(data["source"]),
        source_name=data["source_name"],
        platform=data.get("platform"),
        platform_verified=bool(data.get("platform_verified", False)),
        note=str(data.get("note", "")),
    )


def corridor_obs_to_dict(obs: CorridorTrainObservation) -> dict[str, Any]:
    return to_json_compatible(obs)


def corridor_obs_from_dict(data: dict[str, Any]) -> CorridorTrainObservation:
    return CorridorTrainObservation(
        train_number=data["train_number"],
        train_name=data["train_name"],
        corridor_id=data["corridor_id"],
        delay_minutes=float(data["delay_minutes"]),
        observed_at=datetime.fromisoformat(data["observed_at"]),
        source=DataSourceKind(data["source"]),
        distance_ahead_km=float(data.get("distance_ahead_km", 40.0)),
    )


def candidate_to_dict(cand: CandidateTrain) -> dict[str, Any]:
    return to_json_compatible(cand)


def candidate_from_dict(data: dict[str, Any]) -> CandidateTrain:
    return CandidateTrain(
        train_number=data["train_number"],
        train_name=data["train_name"],
        origin_station=data["origin_station"],
        destination_station=data["destination_station"],
        scheduled_departure=datetime.fromisoformat(data["scheduled_departure"]),
        scheduled_arrival=datetime.fromisoformat(data["scheduled_arrival"]),
        estimated_delay_minutes=float(data.get("estimated_delay_minutes", 0.0)),
        boarding_cutoff_minutes=int(data.get("boarding_cutoff_minutes", 3)),
        platform=data.get("platform"),
        platform_verified=bool(data.get("platform_verified", False)),
        source=DataSourceKind(data.get("source", DataSourceKind.SIMULATION_REPLAY.value)),
    )


def assessment_to_dict(assessment: RiskAssessment) -> dict[str, Any]:
    return to_json_compatible(assessment)


def alert_snapshot_from_dict(data: Optional[dict[str, Any]]) -> PreviousAlertSnapshot:
    if not data:
        return PreviousAlertSnapshot()
    last_state_raw = data.get("last_state")
    last_alert_raw = data.get("last_alert_at")
    return PreviousAlertSnapshot(
        last_state=RiskState(last_state_raw) if last_state_raw else None,
        last_alerted_p_miss=(
            float(data["last_alerted_p_miss"])
            if data.get("last_alerted_p_miss") is not None
            else None
        ),
        last_dedup_key=data.get("last_dedup_key"),
        last_alert_at=(
            datetime.fromisoformat(last_alert_raw) if last_alert_raw else None
        ),
    )
