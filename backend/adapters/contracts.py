"""Abstract runtime contracts for DynamoDB, EventBridge, SNS, and CloudWatch telemetry."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any, Callable, Optional, Protocol

from backend.core import (
    CandidateTrain,
    CorridorTrainObservation,
    Journey,
    PreviousAlertSnapshot,
    RiskState,
    TrainObservation,
)


@dataclass(frozen=True)
class AlertStateRecord:
    """Stored alert deduplication record with optimistic version counter."""

    journey_id: str
    version: int
    last_state: Optional[RiskState]
    last_alerted_p_miss: Optional[float]
    last_dedup_key: Optional[str]
    last_alert_at: Optional[datetime]

    def to_snapshot(self) -> PreviousAlertSnapshot:
        return PreviousAlertSnapshot(
            last_state=self.last_state,
            last_alerted_p_miss=self.last_alerted_p_miss,
            last_dedup_key=self.last_dedup_key,
            last_alert_at=self.last_alert_at,
        )


class DhundhRuntime(Protocol):
    """Unified port abstracting DynamoDB, EventBridge Scheduler/Bus, SNS, and CloudWatch."""

    @property
    def mode_name(self) -> str: ...

    # Trips table
    def save_journey(self, journey: Journey) -> None: ...
    def get_journey(self, journey_id: str) -> Optional[Journey]: ...
    def list_journeys(self, owner_id: str | None = None) -> list[Journey]: ...
    def delete_journey(self, journey_id: str, owner_id: str | None = None) -> bool: ...
    def save_latest_assessment(
        self, journey_id: str, assessment_dict: dict[str, Any]
    ) -> None: ...
    def get_latest_assessment(self, journey_id: str) -> Optional[dict[str, Any]]: ...
    def list_assessment_history(self, journey_id: str) -> list[dict[str, Any]]: ...

    # Observations table (with TTL)
    def put_observation(
        self,
        journey_id: str,
        leg: str,
        observation: TrainObservation,
        ttl_seconds: int = 21600,
    ) -> int: ...
    def reset_journey_runtime_state(self, journey_id: str, corridor_id: str) -> None: ...
    def get_latest_observation(
        self, journey_id: str, leg: str, now_epoch: Optional[int] = None
    ) -> Optional[TrainObservation]: ...
    def put_corridor_observation(
        self,
        corridor_id: str,
        observation: CorridorTrainObservation,
        ttl_seconds: int = 21600,
    ) -> None: ...
    def get_corridor_observations(
        self, corridor_id: str, now_epoch: Optional[int] = None
    ) -> list[CorridorTrainObservation]: ...

    # Candidate backups per journey
    def put_candidates(
        self, journey_id: str, candidates: list[CandidateTrain]
    ) -> None: ...
    def get_candidates(self, journey_id: str) -> list[CandidateTrain]: ...

    # AlertState table (conditional writes)
    def get_alert_state(self, journey_id: str) -> Optional[AlertStateRecord]: ...
    def conditional_put_alert_state(
        self,
        *,
        journey_id: str,
        expected_version: int,
        new_state: RiskState,
        p_miss: float,
        dedup_key: str,
        alert_at: datetime,
    ) -> bool: ...

    # Notifications & Audit trail
    def record_notification(self, entry: dict[str, Any]) -> None: ...
    def list_notifications(self, journey_id: str) -> list[dict[str, Any]]: ...

    # Journey History
    def save_history_entry(self, entry: dict[str, Any]) -> None: ...
    def list_history(self) -> list[dict[str, Any]]: ...

    # EventBridge Scheduler (retries=0, deleted on journey end)
    def create_schedule(
        self, journey_id: str, interval_seconds: int = 60, max_retries: int = 0
    ) -> dict[str, Any]: ...
    def delete_schedule(self, journey_id: str) -> bool: ...
    def get_schedule(self, journey_id: str) -> Optional[dict[str, Any]]: ...
    def list_schedules(self) -> list[dict[str, Any]]: ...
    def touch_schedule_heartbeat(self, journey_id: str, timestamp: datetime) -> None: ...

    # EventBridge Bus (risk.changed)
    def register_event_handler(
        self, detail_type: str, handler: Callable[[dict[str, Any]], Any]
    ) -> None: ...
    def publish_event(
        self, source: str, detail_type: str, detail: dict[str, Any]
    ) -> dict[str, Any]: ...
    def list_events(self, journey_id: Optional[str] = None) -> list[dict[str, Any]]: ...

    # SNS
    def publish_sns_alert(
        self,
        *,
        journey_id: str,
        subject: str,
        message: str,
        channels: list[str],
        metadata: dict[str, Any],
    ) -> dict[str, Any]: ...

    # CloudWatch-style metrics & alarms
    def record_metric(self, name: str, value: float, dimensions: dict[str, str]) -> None: ...
    def evaluate_alarms(self, now: Optional[datetime] = None) -> dict[str, Any]: ...
