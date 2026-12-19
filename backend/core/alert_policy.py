"""Cost-based alert policy, state thresholds, hysteresis, and deduplication keys."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Optional

from .models import (
    AlertDecision,
    FogSeverity,
    FreshnessAssessment,
    RiskState,
    TravellerProfile,
)

# Standard state thresholds from PPT Slide 05:
# - CALM: < 15%
# - WATCH: 15% to 50%
# - ACT: > 50% (shifted earlier for elderly / wheelchair travellers)
CALM_MAX_P_MISS = 0.15
STANDARD_ACT_MIN_P_MISS = 0.50
ELDER_OR_WHEELCHAIR_ACT_MIN_P_MISS = 0.42
STALE_CORRIDOR_ACT_MIN_P_MISS = 0.65
HYSTERESIS_JUMP_THRESHOLD = 0.15  # 15 percentage-point jump
MIN_ACTION_LEAD_TIME_MINUTES = 5.0


@dataclass(frozen=True)
class PreviousAlertSnapshot:
    """Persisted alert state used for hysteresis and deduplication."""

    last_state: Optional[RiskState] = None
    last_alerted_p_miss: Optional[float] = None
    last_dedup_key: Optional[str] = None
    last_alert_at: Optional[datetime] = None


def _cost_parameters(traveller: TravellerProfile) -> tuple[float, float]:
    """Return (cost_of_miss, cost_of_false_alarm) calibrated by traveller vulnerability."""
    miss_cost = 100.0
    if traveller.elderly:
        miss_cost += 35.0
    if traveller.wheelchair:
        miss_cost += 40.0
    if traveller.has_luggage:
        miss_cost += 15.0

    if traveller.alert_tone == "early":
        false_alarm_cost = 24.0
    elif traveller.alert_tone == "gentle":
        false_alarm_cost = 42.0
    else:
        false_alarm_cost = 32.0
    return miss_cost, false_alarm_cost


def resolve_act_threshold(traveller: TravellerProfile) -> tuple[float, str]:
    """Return (act_threshold, explanation) preserving PPT defaults with configurable early alerts."""
    if traveller.custom_act_threshold is not None:
        clamped = round(min(max(traveller.custom_act_threshold, 0.25), 0.70), 2)
        return (
            clamped,
            f"Custom personalised ACT threshold (>{clamped:.0%} vs standard 50% PPT default)",
        )

    if traveller.early_threshold_enabled and (
        traveller.elderly or traveller.wheelchair or traveller.alert_tone == "early"
    ):
        reasons: list[str] = []
        if traveller.elderly:
            reasons.append("elderly passenger")
        if traveller.wheelchair:
            reasons.append("wheelchair assistance")
        if traveller.alert_tone == "early":
            reasons.append("early alert tone")
        return (
            ELDER_OR_WHEELCHAIR_ACT_MIN_P_MISS,
            f"Personalised early ACT threshold (>{ELDER_OR_WHEELCHAIR_ACT_MIN_P_MISS:.0%} vs 50% PPT default) for {', '.join(reasons)}",
        )

    return (
        STANDARD_ACT_MIN_P_MISS,
        "Standard PPT thresholds (CALM <15%, WATCH 15–50%, ACT >50%)",
    )


def classify_risk_state(
    p_miss: float,
    leg1_freshness: FreshnessAssessment,
    fog_severity: FogSeverity,
    traveller: TravellerProfile,
    has_action_lead_time: bool,
) -> RiskState:
    """Determine CALM / WATCH / ACT / UNKNOWN per Slide 05 rules without hiding urgent risk."""
    if leg1_freshness.is_stale:
        # Stale data must never reassure as CALM or WATCH.
        # Urgent risk (e.g. severe corridor collapse OR high already-observed risk >= 65%)
        # is surfaced as ACT so critical connections are never masked behind UNKNOWN.
        if p_miss >= STALE_CORRIDOR_ACT_MIN_P_MISS and (
            has_action_lead_time or fog_severity == FogSeverity.SEVERE or p_miss >= 0.70
        ):
            return RiskState.ACT
        return RiskState.UNKNOWN

    act_threshold, _ = resolve_act_threshold(traveller)

    if p_miss > act_threshold:
        return RiskState.ACT
    if p_miss >= CALM_MAX_P_MISS:
        return RiskState.WATCH
    return RiskState.CALM


def evaluate_alert_policy(
    *,
    journey_id: str,
    state: RiskState,
    p_miss: float,
    traveller: TravellerProfile,
    lead_time_minutes: float,
    previous: Optional[PreviousAlertSnapshot] = None,
    force_platform_alert: bool = False,
    recommended_backup_train: Optional[str] = None,
    has_leg1_observation: bool = True,
) -> AlertDecision:
    """Decide whether to send an SNS notification using cost balance and hysteresis."""
    miss_cost, false_alarm_cost = _cost_parameters(traveller)
    expected_miss_cost = round(p_miss * miss_cost, 2)
    cost_ratio = round(expected_miss_cost / false_alarm_cost, 2)
    has_action_lead_time = lead_time_minutes >= MIN_ACTION_LEAD_TIME_MINUTES

    tone = (
        "supportive_early"
        if (traveller.early_threshold_enabled and (traveller.elderly or traveller.wheelchair))
        else traveller.alert_tone
    )
    act_threshold_used, threshold_explanation = resolve_act_threshold(traveller)

    prev = previous or PreviousAlertSnapshot()
    dedup_bucket = int(round(p_miss * 20)) * 5  # 5% quantized bucket
    backup_tag = recommended_backup_train or "none"
    dedup_key = f"{journey_id}:{state.value}:{backup_tag}:{dedup_bucket}"

    def _decision(should_notify: bool, reason: str, key: str = dedup_key) -> AlertDecision:
        return AlertDecision(
            should_notify=should_notify,
            reason=reason,
            state=state,
            expected_miss_cost=expected_miss_cost,
            false_alarm_cost=false_alarm_cost,
            cost_ratio=cost_ratio,
            lead_time_minutes=round(lead_time_minutes, 1),
            has_action_lead_time=has_action_lead_time,
            dedup_key=key,
            tone=tone,
            act_threshold_used=act_threshold_used,
            threshold_explanation=threshold_explanation,
        )

    if prev.last_dedup_key == dedup_key and not force_platform_alert:
        return _decision(False, "Suppressed duplicate notification (matching alert fingerprint).")

    state_changed = prev.last_state != state
    p_jump = (
        abs(p_miss - prev.last_alerted_p_miss)
        if prev.last_alerted_p_miss is not None
        else p_miss
    )
    meaningful_jump = p_jump >= HYSTERESIS_JUMP_THRESHOLD

    # Never spam on initial CALM state. Only notify CALM if recovering from a previously alerted state.
    if state == RiskState.CALM:
        if (
            prev.last_state in {RiskState.WATCH, RiskState.ACT, RiskState.UNKNOWN}
            and prev.last_alerted_p_miss is not None
        ):
            return _decision(True, f"Connection recovered from {prev.last_state.value} to CALM.")
        return _decision(False, "Connection is CALM (<15% risk); no alert needed.")

    if force_platform_alert and state in {RiskState.WATCH, RiskState.ACT, RiskState.UNKNOWN}:
        return _decision(
            True,
            "Platform change created a significant connection risk shift.",
            key=f"{dedup_key}:pf",
        )

    # Cost-based gating for WATCH/ACT; UNKNOWN notifies once when an active feed goes silent
    if state == RiskState.UNKNOWN:
        if not has_leg1_observation and prev.last_state is None:
            return _decision(
                False,
                "Awaiting initial Leg 1 observation — status shown as UNKNOWN until first update arrives.",
            )
        if state_changed:
            return _decision(
                True,
                "Feed went stale; alerting traveller that status is UNKNOWN and pre-loading backup.",
            )
        return _decision(False, "Already in UNKNOWN state; suppressing repeat stale alert.")

    # WATCH / ACT cost rule: P(miss) * cost(miss) > cost(false alarm)
    cost_beats_false_alarm = expected_miss_cost > false_alarm_cost

    if state == RiskState.ACT:
        if state_changed or meaningful_jump:
            if not has_action_lead_time and prev.last_state == RiskState.ACT:
                return _decision(
                    False,
                    "Already in ACT with insufficient remaining lead time to re-alert.",
                )
            reason = (
                f"State changed to ACT ({p_miss:.0%} miss risk; expected miss cost {expected_miss_cost:.0f} > false alarm {false_alarm_cost:.0f})."
                if state_changed
                else f"Miss risk jumped by {p_jump:.0%} within ACT."
            )
            return _decision(True, reason)

    if state == RiskState.WATCH:
        if (state_changed or meaningful_jump) and (cost_beats_false_alarm or p_miss >= 0.25):
            reason = (
                f"State moved to WATCH ({p_miss:.0%} miss risk)."
                if state_changed
                else f"Miss risk jumped by {p_jump:.0%} within WATCH."
            )
            return _decision(True, reason)
        return _decision(
            False,
            "Hysteresis suppressed WATCH alert (no state change or <15-pt jump / below cost threshold).",
        )

    return _decision(False, "Hysteresis suppressed duplicate or minor risk fluctuation.")
