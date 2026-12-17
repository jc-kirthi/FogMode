"""Observation freshness stamping, age computation, and uncertainty spread."""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from .models import (
    DataSourceKind,
    FreshnessAssessment,
    FreshnessLabel,
    TrainObservation,
)

# Freshness thresholds aligned with Dhundh PPT (Slides 04, 05, 06, 14):
# - <= 6 min from direct feed -> Live
# - > 6 and < 12 min (or heuristic corridor estimate) -> Estimated
# - >= 12 min (or missing observation) -> Stale (triggers UNKNOWN unless critical)
LIVE_MAX_AGE_MINUTES = 6.0
STALE_MIN_AGE_MINUTES = 12.0


def assess_freshness(
    observation: Optional[TrainObservation],
    evaluated_at: datetime,
    *,
    live_max_age: float = LIVE_MAX_AGE_MINUTES,
    stale_min_age: float = STALE_MIN_AGE_MINUTES,
) -> FreshnessAssessment:
    """Stamp an observation with its age, freshness label, simulation flag, and delay spread."""
    if observation is None:
        return FreshnessAssessment(
            label=FreshnessLabel.STALE,
            age_minutes=999.0,
            source=DataSourceKind.ESTIMATED_CORRIDOR,
            source_name="No observation received",
            is_simulated=False,
            is_stale=True,
            uncertainty_spread_minutes=15.0,
        )

    age_minutes = max(
        0.0, (evaluated_at - observation.observed_at).total_seconds() / 60.0
    )
    is_simulated = observation.source in {
        DataSourceKind.SIMULATION_REPLAY,
        DataSourceKind.WHAT_IF_SIMULATION,
    }

    if age_minutes >= stale_min_age:
        label = FreshnessLabel.STALE
        is_stale = True
    elif (
        observation.source == DataSourceKind.ESTIMATED_CORRIDOR
        or age_minutes > live_max_age
    ):
        label = FreshnessLabel.ESTIMATED
        is_stale = False
    else:
        label = FreshnessLabel.LIVE
        is_stale = False

    # Base delay spread (sigma in minutes) widens monotonically with observation age.
    # Fresh live observations carry small GPS/reporting jitter (~2.5m);
    # stale feeds widen substantially as unobserved delay can accumulate.
    base_sigma = 2.5
    if age_minutes <= live_max_age:
        spread = base_sigma + 0.25 * age_minutes
    elif age_minutes < stale_min_age:
        spread = base_sigma + 0.25 * live_max_age + 0.50 * (age_minutes - live_max_age)
    else:
        spread = (
            base_sigma
            + 0.25 * live_max_age
            + 0.50 * (stale_min_age - live_max_age)
            + 0.55 * min(age_minutes - stale_min_age, 35.0)
        )

    return FreshnessAssessment(
        label=label,
        age_minutes=round(age_minutes, 1),
        source=observation.source,
        source_name=observation.source_name,
        is_simulated=is_simulated,
        is_stale=is_stale,
        uncertainty_spread_minutes=round(spread, 2),
    )


def format_source_badge(freshness: FreshnessAssessment) -> str:
    """Return a concise provenance string naming source type, freshness, and age."""
    age_text = (
        "no update"
        if freshness.age_minutes >= 900
        else f"updated {int(round(freshness.age_minutes))} min ago"
    )
    prefix = "Simulation · " if freshness.is_simulated else ""
    return f"{prefix}{freshness.label.value} ({freshness.source_name}) · {age_text}"
