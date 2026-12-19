"""Lambda: Ingest — normalizes train/corridor/platform updates, stamps TTL, and triggers risk engine."""

from __future__ import annotations

import logging
from dataclasses import replace
from datetime import datetime, timezone
from typing import Any, Optional

from backend.adapters.contracts import DhundhRuntime
from backend.adapters.serialization import corridor_obs_from_dict, observation_from_dict
from backend.core import DataSourceKind, TrainObservation

from .risk_engine import handle_risk_evaluation

logger = logging.getLogger("dhundh.lambda.ingest")


def handle_ingest(
    runtime: DhundhRuntime,
    payload: dict[str, Any],
    *,
    trigger_risk_check: bool = True,
) -> dict[str, Any]:
    """Validate and store incoming observations with TTL, then invoke risk evaluation."""
    journey_id = payload["journey_id"]
    journey = runtime.get_journey(journey_id)
    if journey is None:
        raise KeyError(f"Journey '{journey_id}' not found")

    evaluated_at = (
        datetime.fromisoformat(payload["evaluated_at"])
        if payload.get("evaluated_at")
        else datetime.now(timezone.utc)
    )
    now_epoch = int(evaluated_at.timestamp())

    ingested_items: list[str] = []
    force_platform_alert = bool(payload.get("force_platform_alert", False))

    if payload.get("leg1_observation"):
        obs1 = observation_from_dict(payload["leg1_observation"])
        runtime.put_observation(journey_id, "leg1", obs1)
        ingested_items.append(f"leg1:{obs1.train_number}(+{obs1.delay_minutes}m)")

    if payload.get("leg2_observation"):
        obs2 = observation_from_dict(payload["leg2_observation"])
        runtime.put_observation(journey_id, "leg2", obs2)
        ingested_items.append(f"leg2:{obs2.train_number}(+{obs2.delay_minutes}m)")

    for raw_corr in payload.get("corridor_observations") or []:
        corr = corridor_obs_from_dict(raw_corr)
        runtime.put_corridor_observation(journey.corridor_id, corr)
        ingested_items.append(f"corridor:{corr.train_number}(+{corr.delay_minutes}m)")

    # Platform Change Assistant update
    pf_update = payload.get("platform_update")
    if pf_update:
        leg = pf_update.get("leg", "leg2")
        new_pf = pf_update.get("platform")
        verified = bool(pf_update.get("verified", True))
        if leg == "leg1":
            old_pf = journey.leg1.platform
            journey = replace(
                journey,
                leg1=replace(journey.leg1, platform=new_pf, platform_verified=verified),
            )
            if old_pf != new_pf:
                force_platform_alert = True
        else:
            old_pf = journey.leg2.platform
            journey = replace(
                journey,
                leg2=replace(journey.leg2, platform=new_pf, platform_verified=verified),
            )
            if old_pf != new_pf:
                force_platform_alert = True
        runtime.save_journey(journey)
        ingested_items.append(f"platform:{leg}->PF{new_pf}(verified={verified})")

    runtime.touch_schedule_heartbeat(journey_id, evaluated_at)
    runtime.record_metric(
        "ObservationsIngested",
        float(max(1, len(ingested_items))),
        {"JourneyId": journey_id},
    )
    logger.info("ingest.completed journey_id=%s items=%s", journey_id, ingested_items)

    assessment_dict: Optional[dict[str, Any]] = None
    if trigger_risk_check:
        assessment_dict = handle_risk_evaluation(
            runtime,
            {
                "journey_id": journey_id,
                "evaluated_at": evaluated_at.isoformat(),
                "now_epoch": now_epoch,
                "force_platform_alert": force_platform_alert,
            },
        )

    return {
        "journey_id": journey_id,
        "ingested": ingested_items,
        "evaluated_at": evaluated_at.isoformat(),
        "assessment": assessment_dict,
    }


def lambda_handler(event: dict[str, Any], context: Any = None) -> dict[str, Any]:
    """AWS Lambda entrypoint for IngestFunction (EventBridge Scheduler / API trigger)."""
    from backend.adapters.factory import create_runtime

    runtime = create_runtime()
    return handle_ingest(runtime, event)
