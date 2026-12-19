"""Lambda: Notifier — conditional-write deduplication and Amazon SNS alert delivery."""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone
from typing import Any

from backend.adapters.contracts import DhundhRuntime
from backend.core import RiskState

logger = logging.getLogger("dhundh.lambda.notifier")


def _format_alert_copy(
    *,
    journey_title: str,
    language: str,
    state: RiskState,
    p_miss: float,
    reason: str,
    top_alt: dict[str, Any] | None,
    is_simulated: bool,
    data_label: str,
) -> tuple[str, str]:
    pct = int(round(p_miss * 100))
    sim_tag = f"[{data_label}] " if is_simulated else ""

    if language == "hi":
        subject = f"{sim_tag}Dhundh {state.value}: {journey_title}"
        lines = [
            f"{sim_tag}यात्रा '{journey_title}' — स्थिति: {state.value} (छूटने की संभावना {pct}%)",
            f"कारण: {reason}",
        ]
        if top_alt:
            lines.append(
                f"सुझावित विकल्प: {top_alt['train_number']} {top_alt['train_name']} "
                f"(पकड़ने की संभावना {int(round(top_alt['catch_probability']*100))}%, {top_alt['platform_display']})"
            )
        return subject, "\n".join(lines)

    subject = f"{sim_tag}Dhundh {state.value}: {journey_title} ({pct}% miss risk)"
    lines = [
        f"{sim_tag}Journey '{journey_title}' — {state.value} ({pct}% miss risk)",
        f"Why: {reason}",
    ]
    if top_alt:
        lines.append(
            f"Recommended backup: {top_alt['train_number']} {top_alt['train_name']} "
            f"({int(round(top_alt['catch_probability']*100))}% catch probability, {top_alt['platform_display']})"
        )
    return subject, "\n".join(lines)


def handle_notifier(
    runtime: DhundhRuntime, event_envelope: dict[str, Any]
) -> dict[str, Any]:
    """Process risk.changed EventBridge event, enforce conditional write dedupe, and publish to SNS."""
    detail = event_envelope.get("detail") or event_envelope
    journey_id = detail["journey_id"]
    alert_decision = detail["alert_decision"]

    if not alert_decision.get("should_notify", False):
        return {
            "journey_id": journey_id,
            "dispatched": False,
            "reason": alert_decision.get("reason", "Policy gated off notification."),
        }

    journey = runtime.get_journey(journey_id)
    if journey is None:
        return {"journey_id": journey_id, "dispatched": False, "reason": "Journey not found."}

    new_state = RiskState(detail["state"])
    p_miss = float(detail["p_miss"])
    dedup_key = str(alert_decision["dedup_key"])
    alert_at = (
        datetime.fromisoformat(detail["evaluated_at"])
        if detail.get("evaluated_at")
        else datetime.now(timezone.utc)
    )

    current_record = runtime.get_alert_state(journey_id)
    expected_version = current_record.version if current_record else 0

    acquired = runtime.conditional_put_alert_state(
        journey_id=journey_id,
        expected_version=expected_version,
        new_state=new_state,
        p_miss=p_miss,
        dedup_key=dedup_key,
        alert_at=alert_at,
    )

    if not acquired:
        runtime.record_metric("DuplicateAlertsSuppressed", 1.0, {"JourneyId": journey_id})
        logger.info(
            "notifier.dedup_suppressed journey_id=%s dedup_key=%s", journey_id, dedup_key
        )
        return {
            "journey_id": journey_id,
            "dispatched": False,
            "reason": "Conditional write rejected duplicate or concurrent alert.",
            "dedup_key": dedup_key,
        }

    channels: list[str] = []
    if journey.traveller.sns_push_enabled:
        channels.append("push")
    if journey.traveller.sns_sms:
        channels.append(f"sms:{journey.traveller.sns_sms}")
    if journey.traveller.sns_email:
        channels.append(f"email:{journey.traveller.sns_email}")
    if not channels:
        channels.append("push")

    subject, body = _format_alert_copy(
        journey_title=journey.title,
        language=journey.traveller.language,
        state=new_state,
        p_miss=p_miss,
        reason=alert_decision["reason"],
        top_alt=detail.get("top_alternative"),
        is_simulated=bool(detail.get("is_simulated", False)),
        data_label=str(detail.get("data_label", "Live Feed")),
    )

    try:
        sns_result = runtime.publish_sns_alert(
            journey_id=journey_id,
            subject=subject,
            message=body,
            channels=channels,
            metadata={
                "state": new_state.value,
                "p_miss": p_miss,
                "dedup_key": dedup_key,
                "tone": alert_decision.get("tone"),
                "is_simulated": bool(detail.get("is_simulated", False)),
                "data_label": detail.get("data_label"),
                "evaluated_at": alert_at.isoformat(),
            },
        )
    except Exception as exc:
        logger.warning("notifier.external_delivery_failed journey_id=%s error=%s", journey_id, type(exc).__name__)
        sns_result = {
            "notification_id": f"in-app-{uuid.uuid4().hex[:12]}",
            "journey_id": journey_id,
            "delivery_mode": "IN_APP_FALLBACK",
            "status": "SNS_FAILED",
            "channels": channels,
            "subject": subject,
            "message": body,
            "dedup_key": dedup_key,
            "created_at": alert_at.isoformat(),
        }
        runtime.record_notification(sns_result)
        runtime.record_metric("NotificationExternalDeliveryFailures", 1.0, {"JourneyId": journey_id})
    runtime.record_metric(
        "AlertsDispatched", 1.0, {"JourneyId": journey_id, "State": new_state.value}
    )
    return {
        "journey_id": journey_id,
        "dispatched": True,
        "notification": sns_result,
    }


def lambda_handler(event: dict[str, Any], context: Any = None) -> dict[str, Any]:
    """AWS Lambda entrypoint for NotifierFunction (EventBridge risk.changed target)."""
    from backend.adapters.factory import create_runtime
    from .pipeline import wire_runtime_handlers

    runtime = wire_runtime_handlers(create_runtime())
    return handle_notifier(runtime, event)
