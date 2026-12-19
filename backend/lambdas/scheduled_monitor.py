"""Scheduled journey/provider health and reassessment entrypoints."""

from __future__ import annotations

import json
import logging
from typing import Any
from datetime import datetime, timezone

from backend.adapters.factory import create_runtime
from backend.lambdas.risk_engine import handle_risk_evaluation

logger = logging.getLogger("dhundh.scheduled_monitor")


def lambda_handler(event: dict[str, Any], context: Any = None) -> dict[str, Any]:
    runtime = create_runtime()
    journey_id = event.get("journey_id") or event.get("detail", {}).get("journey_id")
    if not journey_id:
        logger.warning("scheduled_monitor.missing_journey_id")
        return {"status": "failed", "reason": "journey_id_required"}

    journey = runtime.get_journey(str(journey_id))
    if journey is None:
        runtime.delete_schedule(str(journey_id))
        return {"status": "completed", "reason": "journey_not_found_schedule_deleted"}
    if not journey.armed:
        runtime.delete_schedule(str(journey_id))
        return {"status": "completed", "reason": "journey_disarmed_schedule_deleted"}

    runtime.touch_schedule_heartbeat(str(journey_id), datetime.now(timezone.utc))
    try:
        assessment = handle_risk_evaluation(
            runtime,
            {
                "journey_id": str(journey_id),
                "evaluated_at": datetime.now(timezone.utc).isoformat(),
            },
        )
    except Exception as exc:
        logger.exception("scheduled_monitor.risk_reassessment_failed journey_id=%s", journey_id)
        return {
            "status": "failed",
            "journey_id": str(journey_id),
            "error": type(exc).__name__,
        }
    return {
        "status": "completed",
        "journey_id": str(journey_id),
        "assessment_state": assessment.get("state"),
        "dedup": "scheduled-risk-reassessment",
    }
