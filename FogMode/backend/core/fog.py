"""Fog corridor intelligence: upstream disruption pattern analysis and delay drift."""

from __future__ import annotations

from statistics import mean
from typing import Sequence

from .models import (
    CorridorTrainObservation,
    DataSourceKind,
    FogCorridorAnalysis,
    FogSeverity,
)


def apply_fog_override(
    corridor_id: str,
    severity: FogSeverity,
    *,
    leg1_age_minutes: float = 0.0,
) -> FogCorridorAnalysis:
    """Construct a simulated FogCorridorAnalysis for a requested What-If severity."""
    params: dict[FogSeverity, tuple[float, float, float, int]] = {
        FogSeverity.CLEAR: (0.05, 1.0, 4.0, 0),
        FogSeverity.MODERATE: (0.18, 1.12, 16.0, 0),
        FogSeverity.DENSE: (0.35, 1.28, 30.0, 1),
        FogSeverity.SEVERE: (0.55, 1.45, 48.0, 2),
    }
    drift, base_mult, mean_delay, severe_cnt = params[severity]
    staleness_amp = 1.0 + min(max(leg1_age_minutes - 6.0, 0.0) * 0.015, 0.25)
    mult = round(base_mult * staleness_amp, 3)
    label = severity.value.replace("_", " ").title()
    return FogCorridorAnalysis(
        corridor_id=corridor_id,
        severity=severity,
        trains_analysed=max(2, severe_cnt),
        severe_delay_count=severe_cnt,
        mean_corridor_delay_minutes=mean_delay,
        drift_per_minute=drift,
        uncertainty_multiplier=mult,
        source=DataSourceKind.WHAT_IF_SIMULATION,
        is_simulated=True,
        summary=f"What-If {label}: simulated drift +{drift:.2f} min/min and {mult}x uncertainty spread.",
        factors=(
            f"Simulated {label} fog regime (+{drift:.2f} min/min drift, {mult}x uncertainty)",
        ),
    )


def analyse_fog_corridor(
    corridor_id: str,
    observations: Sequence[CorridorTrainObservation],
    *,
    leg1_age_minutes: float = 0.0,
) -> FogCorridorAnalysis:
    """Analyse upstream trains on the same corridor to infer fog drift and spread.

    Honest note (PPT Slide 04): fog corridor priors are heuristics tuned on recorded
    fog nights and labelled as Estimated / Simulation when replay data is used.
    """
    if not observations:
        return FogCorridorAnalysis(
            corridor_id=corridor_id,
            severity=FogSeverity.CLEAR,
            trains_analysed=0,
            severe_delay_count=0,
            mean_corridor_delay_minutes=0.0,
            drift_per_minute=0.0,
            uncertainty_multiplier=1.0,
            source=DataSourceKind.ESTIMATED_CORRIDOR,
            is_simulated=False,
            summary="No corridor congestion reported ahead.",
            factors=("No upstream corridor delays observed",),
        )

    delays = [max(0.0, obs.delay_minutes) for obs in observations]
    mean_delay = mean(delays)
    severe_40_plus = sum(1 for d in delays if d >= 40.0)
    moderate_20_plus = sum(1 for d in delays if d >= 20.0)
    is_simulated = any(
        obs.source in {DataSourceKind.SIMULATION_REPLAY, DataSourceKind.WHAT_IF_SIMULATION}
        for obs in observations
    )
    dominant_source = (
        DataSourceKind.SIMULATION_REPLAY
        if is_simulated
        else DataSourceKind.ESTIMATED_CORRIDOR
    )

    if severe_40_plus >= 2 or mean_delay >= 42.0:
        severity = FogSeverity.SEVERE
        drift_per_min = 0.55
        base_mult = 1.45
    elif severe_40_plus >= 1 or mean_delay >= 25.0:
        severity = FogSeverity.DENSE
        drift_per_min = 0.35
        base_mult = 1.28
    elif moderate_20_plus >= 1 or mean_delay >= 12.0:
        severity = FogSeverity.MODERATE
        drift_per_min = 0.18
        base_mult = 1.12
    else:
        severity = FogSeverity.CLEAR
        drift_per_min = 0.05
        base_mult = 1.0

    # When Leg 1's own feed goes silent, corridor uncertainty amplifies.
    staleness_amp = 1.0 + min(max(leg1_age_minutes - 6.0, 0.0) * 0.015, 0.25)
    uncertainty_multiplier = round(base_mult * staleness_amp, 3)

    factors: list[str] = []
    if severe_40_plus > 0:
        factors.append(
            f"{severe_40_plus} train{'s' if severe_40_plus > 1 else ''} ahead on corridor {corridor_id} running 40+ min late"
        )
    elif moderate_20_plus > 0:
        factors.append(
            f"{moderate_20_plus} train{'s' if moderate_20_plus > 1 else ''} ahead running 20+ min late"
        )
    else:
        factors.append(
            f"{len(observations)} corridor train{'s' if len(observations) > 1 else ''} moving with minor delay (avg +{mean_delay:.0f} min)"
        )

    if leg1_age_minutes >= 12.0 and severity in {FogSeverity.DENSE, FogSeverity.SEVERE}:
        factors.append(
            f"Feed silent for {leg1_age_minutes:.0f} min during {severity.value.lower().replace('_', ' ')} — drift +{drift_per_min:.2f} min/min applied"
        )

    summary = (
        f"{severity.value.replace('_', ' ').title()}: {len(observations)} corridor trains "
        f"averaging +{mean_delay:.0f} min delay ({severe_40_plus} severe 40+ min)."
    )

    return FogCorridorAnalysis(
        corridor_id=corridor_id,
        severity=severity,
        trains_analysed=len(observations),
        severe_delay_count=severe_40_plus,
        mean_corridor_delay_minutes=round(mean_delay, 1),
        drift_per_minute=drift_per_min,
        uncertainty_multiplier=uncertainty_multiplier,
        source=dominant_source,
        is_simulated=is_simulated,
        summary=summary,
        factors=tuple(factors),
    )
