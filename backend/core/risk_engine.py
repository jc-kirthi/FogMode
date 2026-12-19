"""2,000-sample Monte Carlo connection risk engine for Dhundh - Fog Mode."""

from __future__ import annotations

import hashlib
import random
from dataclasses import replace
from datetime import datetime, timedelta
from typing import Optional, Sequence

from .alert_policy import (
    PreviousAlertSnapshot,
    classify_risk_state,
    evaluate_alert_policy,
)
from .alternatives import rank_alternative_trains
from .fog import analyse_fog_corridor
from .freshness import assess_freshness, format_source_badge
from .models import (
    CandidateTrain,
    CorridorTrainObservation,
    DataSourceKind,
    FreshnessAssessment,
    FogSeverity,
    Journey,
    RiskAssessment,
    RiskState,
    TrainObservation,
)
from .transfer import estimate_transfer_time

MONTE_CARLO_SAMPLES = 2000


def _derive_seed(
    journey_id: str,
    evaluated_at: datetime,
    leg1_delay: float,
    leg2_delay: float,
    age_minutes: float,
    extra_transfer: float,
) -> int:
    payload = f"{journey_id}|{evaluated_at.isoformat()}|{leg1_delay:.2f}|{leg2_delay:.2f}|{age_minutes:.2f}|{extra_transfer:.2f}"
    digest = hashlib.sha256(payload.encode("utf-8")).digest()
    return int.from_bytes(digest[:8], "big")


def _percentile(sorted_values: list[float], pct: float) -> float:
    if not sorted_values:
        return 0.0
    idx = (len(sorted_values) - 1) * pct
    lo = int(idx)
    hi = min(lo + 1, len(sorted_values) - 1)
    frac = idx - lo
    return sorted_values[lo] * (1.0 - frac) + sorted_values[hi] * frac


def evaluate_connection_risk(
    *,
    journey: Journey,
    evaluated_at: datetime,
    leg1_observation: Optional[TrainObservation],
    leg2_observation: Optional[TrainObservation] = None,
    corridor_observations: Sequence[CorridorTrainObservation] = (),
    candidates: Sequence[CandidateTrain] = (),
    previous_alert: Optional[PreviousAlertSnapshot] = None,
    extra_transfer_minutes: float = 0.0,
    leg1_platform_override: Optional[str] = None,
    leg1_platform_verified_override: Optional[bool] = None,
    leg2_platform_override: Optional[str] = None,
    leg2_platform_verified_override: Optional[bool] = None,
    force_platform_alert: bool = False,
    fog_severity_override: Optional[FogSeverity] = None,
    sample_count: int = MONTE_CARLO_SAMPLES,
    seed: Optional[int] = None,
) -> RiskAssessment:
    """Evaluate connection risk using a 2,000-sample Monte Carlo simulation.

    Core equation (PPT Slide 04):
        P(miss) = Pr[ A1 + T > D2 - c ]
    where:
        A1 = Leg 1 arrival (scheduled + delay + fog drift + age-widened spread)
        T  = Traveller- & station-aware platform transfer duration
        D2 = Leg 2 departure (scheduled + Leg 2 delay sample >= 0)
        c  = Boarding cutoff before Leg 2 departure
    """
    if sample_count <= 0:
        raise ValueError("sample_count must be positive")

    leg1_freshness = assess_freshness(leg1_observation, evaluated_at)
    leg2_freshness: Optional[FreshnessAssessment] = (
        assess_freshness(leg2_observation, evaluated_at)
        if leg2_observation is not None
        else None
    )

    fog = analyse_fog_corridor(
        journey.corridor_id,
        corridor_observations,
        leg1_age_minutes=leg1_freshness.age_minutes,
    )
    if fog_severity_override is not None:
        fog_defaults = {
            FogSeverity.CLEAR: (0.05, 1.0),
            FogSeverity.MODERATE_FOG: (0.18, 1.12),
            FogSeverity.DENSE_FOG: (0.35, 1.28),
            FogSeverity.SEVERE_FOG: (0.55, 1.45),
        }
        drift, multiplier = fog_defaults[fog_severity_override]
        fog = replace(
            fog,
            severity=fog_severity_override,
            drift_per_minute=drift,
            uncertainty_multiplier=round(multiplier, 3),
            factors=(*fog.factors, f"What-If fog override: {fog_severity_override.value}"),
        )

    eff_leg1_pf = (
        leg1_platform_override
        if leg1_platform_override is not None
        else (leg1_observation.platform if leg1_observation and leg1_observation.platform else journey.leg1.platform)
    )
    eff_leg1_pf_verified = (
        leg1_platform_verified_override
        if leg1_platform_verified_override is not None
        else (
            leg1_observation.platform_verified
            if leg1_observation and leg1_observation.platform is not None
            else journey.leg1.platform_verified
        )
    )
    eff_leg2_pf = (
        leg2_platform_override
        if leg2_platform_override is not None
        else (leg2_observation.platform if leg2_observation and leg2_observation.platform else journey.leg2.platform)
    )
    eff_leg2_pf_verified = (
        leg2_platform_verified_override
        if leg2_platform_verified_override is not None
        else (
            leg2_observation.platform_verified
            if leg2_observation and leg2_observation.platform is not None
            else journey.leg2.platform_verified
        )
    )

    transfer = estimate_transfer_time(
        journey,
        leg1_platform_override=eff_leg1_pf,
        leg1_platform_verified_override=eff_leg1_pf_verified,
        leg2_platform_override=eff_leg2_pf,
        leg2_platform_verified_override=eff_leg2_pf_verified,
        extra_transfer_minutes=extra_transfer_minutes,
    )

    scheduled_buffer_minutes = (
        journey.leg2.scheduled_departure - journey.leg1.scheduled_arrival
    ).total_seconds() / 60.0

    # Leg 1 delay mean + fog drift when observation ages during fog
    base_leg1_delay = max(0.0, leg1_observation.delay_minutes) if leg1_observation else 0.0
    aging_for_drift = max(0.0, min(leg1_freshness.age_minutes - 3.0, 45.0))
    fog_drift_minutes = fog.drift_per_minute * aging_for_drift if leg1_observation else fog.mean_corridor_delay_minutes * 0.4
    leg1_expected_delay = round(base_leg1_delay + fog_drift_minutes, 2)
    leg1_sigma = max(2.0, leg1_freshness.uncertainty_spread_minutes * fog.uncertainty_multiplier)

    # Leg 2 delay mean & spread (Leg 2 lateness can save the connection!)
    if leg2_observation is not None:
        leg2_expected_delay = max(0.0, leg2_observation.delay_minutes)
        leg2_sigma = max(2.0, leg2_freshness.uncertainty_spread_minutes * (1.0 + 0.25 * (fog.uncertainty_multiplier - 1.0)))
    else:
        # Unobserved Leg 2: no assumed delay, small non-negative operational jitter
        leg2_expected_delay = 0.0
        leg2_sigma = 2.5 * fog.uncertainty_multiplier

    rng_seed = (
        seed
        if seed is not None
        else _derive_seed(
            journey.journey_id,
            evaluated_at,
            leg1_expected_delay,
            leg2_expected_delay,
            leg1_freshness.age_minutes,
            extra_transfer_minutes,
        )
    )
    rng = random.Random(rng_seed)

    leg1_arrival_samples: list[float] = []
    margins: list[float] = []
    misses = 0
    saved_by_leg2 = 0

    cutoff = float(journey.boarding_cutoff_minutes)

    for _ in range(sample_count):
        a1_delay = max(0.0, leg1_expected_delay + rng.gauss(0.0, leg1_sigma))
        t_walk = rng.triangular(
            transfer.min_minutes, transfer.max_minutes, transfer.mode_minutes
        )
        d2_delay = max(0.0, leg2_expected_delay + rng.gauss(0.0, leg2_sigma))

        margin_without_leg2_delay = (scheduled_buffer_minutes - cutoff) - (a1_delay + t_walk)
        margin = (scheduled_buffer_minutes + d2_delay - cutoff) - (a1_delay + t_walk)

        leg1_arrival_samples.append(a1_delay)
        margins.append(margin)

        if margin < 0.0:
            misses += 1
        elif margin_without_leg2_delay < 0.0 and margin >= 0.0:
            saved_by_leg2 += 1

    p_miss = round(misses / sample_count, 4)
    saved_by_leg2_pct = round((saved_by_leg2 / sample_count) * 100.0, 1)

    sorted_margins = sorted(margins)
    margin_p10 = round(_percentile(sorted_margins, 0.10), 1)
    margin_p50 = round(_percentile(sorted_margins, 0.50), 1)
    margin_p90 = round(_percentile(sorted_margins, 0.90), 1)
    expected_margin = round(sum(margins) / sample_count, 1)

    # Rank alternative trains using the exact same simulated Leg 1 arrival distribution
    alternatives = rank_alternative_trains(
        journey=journey,
        candidates=candidates,
        leg1_arrival_samples=leg1_arrival_samples,
        leg1_expected_arrival_minutes=leg1_expected_delay,
        extra_transfer_minutes=extra_transfer_minutes,
        leg1_platform_override=eff_leg1_pf,
        leg1_platform_verified_override=eff_leg1_pf_verified,
    )

    # Lead time: minutes available before best feasible backup cutoff (or Leg 2 cutoff)
    best_backup = next((alt for alt in alternatives if alt.catch_probability >= 0.50), None)
    if best_backup is not None:
        lead_time_minutes = max(
            0.0,
            (best_backup.expected_departure - evaluated_at).total_seconds() / 60.0
            - journey.boarding_cutoff_minutes,
        )
    else:
        expected_leg2_dep = journey.leg2.scheduled_departure + timedelta(
            minutes=leg2_expected_delay
        )
        lead_time_minutes = max(
            0.0,
            (expected_leg2_dep - evaluated_at).total_seconds() / 60.0
            - journey.boarding_cutoff_minutes,
        )

    has_action_lead_time = lead_time_minutes >= 5.0

    state = classify_risk_state(
        p_miss=p_miss,
        leg1_freshness=leg1_freshness,
        fog_severity=fog.severity,
        traveller=journey.traveller,
        has_action_lead_time=has_action_lead_time,
    )

    alert_decision = evaluate_alert_policy(
        journey_id=journey.journey_id,
        state=state,
        p_miss=p_miss,
        traveller=journey.traveller,
        lead_time_minutes=lead_time_minutes,
        previous=previous_alert,
        force_platform_alert=force_platform_alert,
        recommended_backup_train=best_backup.train_number if best_backup else None,
        has_leg1_observation=leg1_observation is not None,
    )

    is_simulated = bool(
        leg1_freshness.is_simulated
        or (leg2_freshness and leg2_freshness.is_simulated)
        or fog.is_simulated
    )
    if leg1_freshness.source == DataSourceKind.WHAT_IF_SIMULATION:
        data_label = "What-If Simulation"
    elif is_simulated:
        data_label = "Simulation · Replay"
    elif leg1_freshness.is_stale:
        data_label = "Stale Feed"
    else:
        data_label = "Live Feed"

    why_factors = _build_why_factors(
        leg1_observation=leg1_observation,
        leg1_freshness=leg1_freshness,
        leg2_observation=leg2_observation,
        leg1_expected_delay=leg1_expected_delay,
        fog_drift_minutes=fog_drift_minutes,
        transfer_min=transfer.min_minutes,
        transfer_max=transfer.max_minutes,
        transfer_factors=transfer.factors,
        fog_factors=fog.factors,
        saved_by_leg2_pct=saved_by_leg2_pct,
        state=state,
        p_miss=p_miss,
    )

    headline = _build_headline(state, p_miss, best_backup.train_number if best_backup else None, best_backup.expected_departure if best_backup else None)

    return RiskAssessment(
        journey_id=journey.journey_id,
        evaluated_at=evaluated_at,
        state=state,
        p_miss=p_miss,
        sample_count=sample_count,
        scheduled_buffer_minutes=round(scheduled_buffer_minutes, 1),
        expected_margin_minutes=expected_margin,
        margin_p10_minutes=margin_p10,
        margin_p50_minutes=margin_p50,
        margin_p90_minutes=margin_p90,
        saved_by_leg2_delay_pct=saved_by_leg2_pct,
        leg1_expected_delay_minutes=leg1_expected_delay,
        leg2_expected_delay_minutes=round(leg2_expected_delay, 2),
        leg1_freshness=leg1_freshness,
        leg2_freshness=leg2_freshness,
        transfer=transfer,
        fog=fog,
        alert_decision=alert_decision,
        alternatives=alternatives,
        why_factors=why_factors,
        headline=headline,
        is_simulated=is_simulated,
        data_label=data_label,
    )


def run_what_if_simulation(
    *,
    journey: Journey,
    evaluated_at: datetime,
    leg1_delay_minutes: float,
    leg2_delay_minutes: float = 0.0,
    transfer_adjustment_minutes: float = 0.0,
    observation_age_minutes: float = 2.0,
    corridor_observations: Sequence[CorridorTrainObservation] = (),
    candidates: Sequence[CandidateTrain] = (),
    leg1_platform_override: Optional[str] = None,
    leg1_platform_verified_override: Optional[bool] = None,
    leg2_platform_override: Optional[str] = None,
    leg2_platform_verified_override: Optional[bool] = None,
    fog_severity_override: Optional[FogSeverity] = None,
    sample_count: int = MONTE_CARLO_SAMPLES,
) -> RiskAssessment:
    """Run a non-mutating What-If simulation through the exact same risk engine."""
    obs_time = evaluated_at - timedelta(minutes=max(0.0, observation_age_minutes))
    sim_leg1 = TrainObservation(
        train_number=journey.leg1.train_number,
        observed_at=obs_time,
        delay_minutes=max(0.0, leg1_delay_minutes),
        source=DataSourceKind.WHAT_IF_SIMULATION,
        source_name="What-If Simulator",
        platform=leg1_platform_override or journey.leg1.platform,
        platform_verified=(
            leg1_platform_verified_override
            if leg1_platform_verified_override is not None
            else journey.leg1.platform_verified
        ),
    )
    sim_leg2 = TrainObservation(
        train_number=journey.leg2.train_number,
        observed_at=evaluated_at - timedelta(minutes=1.0),
        delay_minutes=max(0.0, leg2_delay_minutes),
        source=DataSourceKind.WHAT_IF_SIMULATION,
        source_name="What-If Simulator",
        platform=leg2_platform_override or journey.leg2.platform,
        platform_verified=(
            leg2_platform_verified_override
            if leg2_platform_verified_override is not None
            else journey.leg2.platform_verified
        ),
    )

    return evaluate_connection_risk(
        journey=journey,
        evaluated_at=evaluated_at,
        leg1_observation=sim_leg1,
        leg2_observation=sim_leg2,
        corridor_observations=corridor_observations,
        candidates=candidates,
        extra_transfer_minutes=transfer_adjustment_minutes,
        leg1_platform_override=leg1_platform_override,
        leg1_platform_verified_override=leg1_platform_verified_override,
        leg2_platform_override=leg2_platform_override,
        leg2_platform_verified_override=leg2_platform_verified_override,
        fog_severity_override=fog_severity_override,
        sample_count=sample_count,
    )


def _build_why_factors(
    *,
    leg1_observation: Optional[TrainObservation],
    leg1_freshness: FreshnessAssessment,
    leg2_observation: Optional[TrainObservation],
    leg1_expected_delay: float,
    fog_drift_minutes: float,
    transfer_min: float,
    transfer_max: float,
    transfer_factors: Sequence[str],
    fog_factors: Sequence[str],
    saved_by_leg2_pct: float,
    state: RiskState,
    p_miss: float,
) -> tuple[str, ...]:
    factors: list[str] = [format_source_badge(leg1_freshness)]

    if leg1_observation is not None:
        base = leg1_observation.delay_minutes
        if fog_drift_minutes >= 1.0:
            factors.append(
                f"Leg 1 last reported +{base:.0f} min late; fog & feed age add +{fog_drift_minutes:.1f} min drift (expected +{leg1_expected_delay:.0f} min)"
            )
        else:
            factors.append(f"Leg 1 running +{base:.0f} min late")
    else:
        factors.append("No Leg 1 delay update received yet — status cannot be assumed safe")

    if leg2_observation is not None and leg2_observation.delay_minutes >= 2.0:
        factors.append(
            f"Leg 2 is also +{leg2_observation.delay_minutes:.0f} min late (saves connection in {saved_by_leg2_pct:.0f}% of trials)"
        )
    elif saved_by_leg2_pct >= 5.0:
        factors.append(
            f"Possible Leg 2 departure delay cushions {saved_by_leg2_pct:.0f}% of simulated trials"
        )

    factors.append(f"Transfer walk estimated at {transfer_min:.0f}–{transfer_max:.0f} min")
    for tf in transfer_factors[:2]:
        factors.append(tf)
    for ff in fog_factors:
        factors.append(ff)

    if state == RiskState.UNKNOWN:
        if p_miss >= 0.45:
            factors.append(
                f"Feed is stale, and estimated risk is already elevated (~{p_miss:.0%} miss chance) — treat as urgent and keep backup ready"
            )
        else:
            factors.append(
                "Data is stale — Dhundh refuses to call this connection safe; backup pre-loaded"
            )

    return tuple(factors)


def _build_headline(
    state: RiskState,
    p_miss: float,
    backup_train: Optional[str],
    backup_dep: Optional[datetime],
) -> str:
    pct = int(round(p_miss * 100))
    if state == RiskState.CALM:
        return f"CALM · {pct}% miss risk — connection looks safe"
    if state == RiskState.WATCH:
        return f"WATCH · {pct}% risk of missing — stay alert"
    if state == RiskState.ACT:
        if backup_train and backup_dep:
            return f"ACT · {pct}% miss risk — take {backup_train} ({backup_dep.strftime('%H:%M')})"
        return f"ACT · {pct}% miss risk — prepare backup connection"
    if p_miss >= 0.45:
        return f"UNKNOWN · Est. {pct}% miss risk on stale feed — do not assume safe; backup ready"
    return "UNKNOWN · Feed too old to call safe — backup ready"
