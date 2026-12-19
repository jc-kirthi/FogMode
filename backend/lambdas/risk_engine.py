"""Lambda: Risk Engine — runs 2,000-sample Monte Carlo evaluation and emits risk.changed."""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

from backend.adapters.contracts import DhundhRuntime
from backend.adapters.serialization import assessment_to_dict
from backend.core import evaluate_connection_risk

logger = logging.getLogger("dhundh.lambda.risk_engine")


def handle_risk_evaluation(
    runtime: DhundhRuntime, event: dict[str, Any]
) -> dict[str, Any]:
    """Load latest observations, evaluate 2,000-trial risk, and publish risk.changed."""
    journey_id = event["journey_id"]
    journey = runtime.get_journey(journey_id)
    if journey is None:
        raise KeyError(f"Journey '{journey_id}' not found")

    evaluated_at = (
        datetime.fromisoformat(event["evaluated_at"])
        if event.get("evaluated_at")
        else datetime.now(timezone.utc)
    )
    now_epoch = int(event.get("now_epoch") or evaluated_at.timestamp())

    leg1_obs = runtime.get_latest_observation(journey_id, "leg1", now_epoch=now_epoch)
    leg2_obs = runtime.get_latest_observation(journey_id, "leg2", now_epoch=now_epoch)
    corridor_obs = runtime.get_corridor_observations(
        journey.corridor_id, now_epoch=now_epoch
    )
    candidates = runtime.get_candidates(journey_id)
    alert_rec = runtime.get_alert_state(journey_id)
    prev_snapshot = alert_rec.to_snapshot() if alert_rec else None

    assessment = evaluate_connection_risk(
        journey=journey,
        evaluated_at=evaluated_at,
        leg1_observation=leg1_obs,
        leg2_observation=leg2_obs,
        corridor_observations=corridor_obs,
        candidates=candidates,
        previous_alert=prev_snapshot,
        force_platform_alert=bool(event.get("force_platform_alert", False)),
    )

    assessment_dict = assessment_to_dict(assessment)
    runtime.save_latest_assessment(journey_id, assessment_dict)
    runtime.record_metric(
        "ConnectionMissProbability",
        assessment.p_miss,
        {"JourneyId": journey_id, "State": assessment.state.value},
    )

    prev_state = alert_rec.last_state if alert_rec else None
    state_changed = prev_state != assessment.state
    if assessment.alert_decision.should_notify or state_changed:
        runtime.publish_event(
            source="dhundh.risk_engine",
            detail_type="risk.changed",
            detail={
                "journey_id": journey_id,
                "evaluated_at": evaluated_at.isoformat(),
                "previous_state": prev_state.value if prev_state else None,
                "state": assessment.state.value,
                "p_miss": assessment.p_miss,
                "headline": assessment.headline,
                "is_simulated": assessment.is_simulated,
                "data_label": assessment.data_label,
                "alert_decision": assessment_dict["alert_decision"],
                "top_alternative": (
                    assessment_dict["alternatives"][0]
                    if assessment_dict["alternatives"]
                    else None
                ),
                "why_factors": assessment_dict["why_factors"],
            },
        )

    logger.info(
        "risk_engine.evaluated journey_id=%s state=%s p_miss=%.3f notify=%s",
        journey_id,
        assessment.state.value,
        assessment.p_miss,
        assessment.alert_decision.should_notify,
    )
    return assessment_dict


def lambda_handler(event: dict[str, Any], context: Any = None) -> dict[str, Any]:
    """AWS Lambda entrypoint for RiskEngineFunction (DynamoDB Streams / direct trigger)."""
    from backend.adapters.factory import create_runtime

    runtime = create_runtime()
    # Handle DynamoDB Stream batch or direct invocation payload
    records = event.get("Records")
    if records:
        results = []
        for rec in records:
            new_img = rec.get("dynamodb", {}).get("NewImage", {})
            jid = new_img.get("journey_id", {}).get("S")
            if jid:
                results.append(handle_risk_evaluation(runtime, {"journey_id": jid}))
        return {"processed": len(results), "results": results}
    return handle_risk_evaluation(runtime, event)
