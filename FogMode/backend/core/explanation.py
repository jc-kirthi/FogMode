"""Plain-language decision explanation builder for Dhundh risk assessments."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from .models import Journey, RiskAssessment, RiskState


def build_decision_explanation(
    journey: Journey,
    assessment: RiskAssessment,
) -> dict[str, Any]:
    """Generate a transparent, plain-language explanation of the risk calculation.

    Strictly describes the deterministic & Monte Carlo inputs without claiming ML/AI.
    """
    pct = int(round(assessment.p_miss * 100))
    fresh = assessment.leg1_freshness
    expected_leg1_arr = journey.leg1.scheduled_arrival + timedelta(
        minutes=assessment.leg1_expected_delay_minutes
    )
    expected_leg2_dep = journey.leg2.scheduled_departure + timedelta(
        minutes=assessment.leg2_expected_delay_minutes
    )

    if fresh.age_minutes >= 900:
        info_received = (
            f"No live or simulated delay update has been received yet for Leg 1 "
            f"({journey.leg1.train_number})."
        )
        freshness_text = "No observation received (classified as Stale)."
    else:
        info_received = (
            f"Leg 1 ({journey.leg1.train_number}) reported +{assessment.leg1_expected_delay_minutes:.0f} min "
            f"expected delay from {fresh.source_name}; Leg 2 ({journey.leg2.train_number}) "
            f"expected delay is +{assessment.leg2_expected_delay_minutes:.0f} min."
        )
        freshness_text = (
            f"Latest Leg 1 update is {fresh.age_minutes:.0f} min old "
            f"({fresh.label.value}; delay uncertainty spread ±{fresh.uncertainty_spread_minutes:.1f} min)."
        )

    transfer_text = (
        f"Transfer at {journey.junction_station} is estimated at "
        f"{assessment.transfer.min_minutes:.0f}–{assessment.transfer.max_minutes:.0f} min "
        f"(mode {assessment.transfer.mode_minutes:.1f} min), accounting for station layout and passenger profile."
    )

    margin_text = (
        f"With scheduled buffer {assessment.scheduled_buffer_minutes:.0f} min and "
        f"{journey.boarding_cutoff_minutes} min boarding cutoff, median remaining margin is "
        f"{assessment.margin_p50_minutes:.1f} min (p10: {assessment.margin_p10_minutes:.1f} min, "
        f"p90: {assessment.margin_p90_minutes:.1f} min)."
    )

    fog_text = (
        f"Corridor {assessment.fog.corridor_id} is in {assessment.fog.severity.value.replace('_', ' ')} "
        f"(uncertainty multiplier {assessment.fog.uncertainty_multiplier}x, "
        f"drift +{assessment.fog.drift_per_minute:.2f} min/min)."
    )

    if assessment.state == RiskState.ACT:
        next_action = (
            f"High risk ({pct}% miss chance). Review top backup "
            f"{assessment.alternatives[0].train_number} ({assessment.alternatives[0].train_name}) "
            f"and prepare to switch if Leg 1 does not recover."
            if assessment.alternatives
            else f"High risk ({pct}% miss chance). Prepare an alternative connection at {journey.junction_station}."
        )
    elif assessment.state == RiskState.WATCH:
        next_action = (
            f"Moderate risk ({pct}% miss chance). Stay ready at arrival, confirm platform signage "
            f"at {journey.junction_station}, and keep backup options handy."
        )
    elif assessment.state == RiskState.UNKNOWN:
        next_action = (
            "Feed data is missing or stale. Do not assume the connection is safe — "
            "check station announcements and keep a backup train identified."
        )
    else:
        next_action = (
            f"Connection looks safe ({pct}% miss chance). Proceed with normal transfer at {journey.junction_station}."
        )

    narrative = (
        f"Leg 1 ({journey.leg1.train_number}) is expected to arrive around "
        f"{expected_leg1_arr.strftime('%H:%M')} (+{assessment.leg1_expected_delay_minutes:.0f} min). "
        f"Your estimated transfer takes {assessment.transfer.min_minutes:.0f}–{assessment.transfer.max_minutes:.0f} min "
        f"before Leg 2 ({journey.leg2.train_number}) departs around {expected_leg2_dep.strftime('%H:%M')}. "
        f"Across {assessment.sample_count:,} Monte Carlo trials, the estimated miss risk is {pct}% ({assessment.state.value})."
    )

    return {
        "narrative": narrative,
        "expected_leg1_arrival": expected_leg1_arr.isoformat(),
        "expected_leg2_departure": expected_leg2_dep.isoformat(),
        "information_received": info_received,
        "data_freshness": freshness_text,
        "estimated_delay": f"Leg 1 +{assessment.leg1_expected_delay_minutes:.1f} min, Leg 2 +{assessment.leg2_expected_delay_minutes:.1f} min",
        "transfer_needed": transfer_text,
        "connection_margin": margin_text,
        "fog_influence": fog_text,
        "alert_reason": assessment.alert_decision.reason,
        "next_action": next_action,
    }


def build_decision_explanation_from_dict(
    journey: Journey,
    assessment: dict[str, Any],
) -> dict[str, Any]:
    """Build the same plain-language explanation from a serialized RiskAssessment dict."""
    pct = int(round(float(assessment["p_miss"]) * 100))
    fresh = assessment["leg1_freshness"]
    leg1_delay = float(assessment["leg1_expected_delay_minutes"])
    leg2_delay = float(assessment["leg2_expected_delay_minutes"])
    expected_leg1_arr = journey.leg1.scheduled_arrival + timedelta(minutes=leg1_delay)
    expected_leg2_dep = journey.leg2.scheduled_departure + timedelta(minutes=leg2_delay)

    if float(fresh["age_minutes"]) >= 900:
        info_received = (
            f"No live or simulated delay update has been received yet for Leg 1 "
            f"({journey.leg1.train_number})."
        )
        freshness_text = "No observation received (classified as Stale)."
    else:
        info_received = (
            f"Leg 1 ({journey.leg1.train_number}) reported +{leg1_delay:.0f} min "
            f"expected delay from {fresh['source_name']}; Leg 2 ({journey.leg2.train_number}) "
            f"expected delay is +{leg2_delay:.0f} min."
        )
        freshness_text = (
            f"Latest Leg 1 update is {float(fresh['age_minutes']):.0f} min old "
            f"({fresh['label']}; delay uncertainty spread ±{float(fresh['uncertainty_spread_minutes']):.1f} min)."
        )

    tr = assessment["transfer"]
    transfer_text = (
        f"Transfer at {journey.junction_station} is estimated at "
        f"{float(tr['min_minutes']):.0f}–{float(tr['max_minutes']):.0f} min "
        f"(mode {float(tr['mode_minutes']):.1f} min), accounting for station layout and passenger profile."
    )
    margin_text = (
        f"With scheduled buffer {float(assessment['scheduled_buffer_minutes']):.0f} min and "
        f"{journey.boarding_cutoff_minutes} min boarding cutoff, median remaining margin is "
        f"{float(assessment['margin_p50_minutes']):.1f} min "
        f"(p10: {float(assessment['margin_p10_minutes']):.1f} min, "
        f"p90: {float(assessment['margin_p90_minutes']):.1f} min)."
    )
    fog = assessment["fog"]
    fog_text = (
        f"Corridor {fog['corridor_id']} is in {str(fog['severity']).replace('_', ' ')} "
        f"(uncertainty multiplier {fog['uncertainty_multiplier']}x, "
        f"drift +{float(fog['drift_per_minute']):.2f} min/min)."
    )

    state = str(assessment["state"])
    alts = assessment.get("alternatives") or []
    if state == "ACT":
        next_action = (
            f"High risk ({pct}% miss chance). Review top backup "
            f"{alts[0]['train_number']} ({alts[0]['train_name']}) "
            f"and prepare to switch if Leg 1 does not recover."
            if alts
            else f"High risk ({pct}% miss chance). Prepare an alternative connection at {journey.junction_station}."
        )
    elif state == "WATCH":
        next_action = (
            f"Moderate risk ({pct}% miss chance). Stay ready at arrival, confirm platform signage "
            f"at {journey.junction_station}, and keep backup options handy."
        )
    elif state == "UNKNOWN":
        next_action = (
            "Feed data is missing or stale. Do not assume the connection is safe — "
            "check station announcements and keep a backup train identified."
        )
    else:
        next_action = (
            f"Connection looks safe ({pct}% miss chance). Proceed with normal transfer at {journey.junction_station}."
        )

    narrative = (
        f"Leg 1 ({journey.leg1.train_number}) is expected to arrive around "
        f"{expected_leg1_arr.strftime('%H:%M')} (+{leg1_delay:.0f} min). "
        f"Your estimated transfer takes {float(tr['min_minutes']):.0f}–{float(tr['max_minutes']):.0f} min "
        f"before Leg 2 ({journey.leg2.train_number}) departs around {expected_leg2_dep.strftime('%H:%M')}. "
        f"Across {int(assessment['sample_count']):,} Monte Carlo trials, the estimated miss risk is {pct}% ({state})."
    )

    return {
        "narrative": narrative,
        "expected_leg1_arrival": expected_leg1_arr.isoformat(),
        "expected_leg2_departure": expected_leg2_dep.isoformat(),
        "information_received": info_received,
        "data_freshness": freshness_text,
        "estimated_delay": f"Leg 1 +{leg1_delay:.1f} min, Leg 2 +{leg2_delay:.1f} min",
        "transfer_needed": transfer_text,
        "connection_margin": margin_text,
        "fog_influence": fog_text,
        "alert_reason": assessment["alert_decision"]["reason"],
        "next_action": next_action,
    }
