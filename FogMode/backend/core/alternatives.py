"""Smart alternative connecting train ranking with verified-platform gating."""

from __future__ import annotations

from datetime import timedelta
from typing import Sequence

from .models import CandidateTrain, Journey, RankedAlternative
from .transfer import estimate_transfer_time


def rank_alternative_trains(
    *,
    journey: Journey,
    candidates: Sequence[CandidateTrain],
    leg1_arrival_samples: Sequence[float],
    leg1_expected_arrival_minutes: float,
    extra_transfer_minutes: float = 0.0,
    leg1_platform_override: str | None = None,
    leg1_platform_verified_override: bool | None = None,
) -> tuple[RankedAlternative, ...]:
    """Score and rank alternative trains by P(catch), wait time, and arrival time.

    `leg1_arrival_samples` are offsets in minutes relative to `journey.leg1.scheduled_arrival`.
    Platform numbers are NEVER shown unless `candidate.platform_verified` is True.
    """
    if not candidates or not leg1_arrival_samples:
        return ()

    base_time = journey.leg1.scheduled_arrival
    sample_count = len(leg1_arrival_samples)
    scored: list[dict] = []

    for cand in candidates:
        cand_dep_offset = (
            cand.scheduled_departure - base_time
        ).total_seconds() / 60.0 + max(0.0, cand.estimated_delay_minutes)
        cand_cutoff_offset = cand_dep_offset - cand.boarding_cutoff_minutes

        transfer = estimate_transfer_time(
            journey,
            leg1_platform_override=leg1_platform_override,
            leg1_platform_verified_override=leg1_platform_verified_override,
            leg2_platform_override=cand.platform,
            leg2_platform_verified_override=cand.platform_verified,
            extra_transfer_minutes=extra_transfer_minutes,
        )

        # Deterministic mid-transfer + spread aligned across the 2,000 samples
        caught = 0
        for idx, a1_offset in enumerate(leg1_arrival_samples):
            # Spread evenly across triangular quantile approximation for speed & consistency
            q = (idx + 0.5) / sample_count
            t_walk = _triangular_quantile(
                transfer.min_minutes, transfer.mode_minutes, transfer.max_minutes, q
            )
            if a1_offset + t_walk <= cand_cutoff_offset:
                caught += 1

        p_catch = caught / sample_count
        expected_dep = cand.scheduled_departure + timedelta(
            minutes=max(0.0, cand.estimated_delay_minutes)
        )
        expected_arr = cand.scheduled_arrival + timedelta(
            minutes=max(0.0, cand.estimated_delay_minutes)
        )
        expected_leg1_arr = base_time + timedelta(
            minutes=leg1_expected_arrival_minutes
        )
        wait_minutes = max(
            0.0, (expected_dep - expected_leg1_arr).total_seconds() / 60.0
        )

        # Composite score: prioritize viable P(catch) (>=50%), then balance wait, arrival, and verified platform.
        trip_hours = max(
            0.0, (expected_arr - base_time).total_seconds() / 3600.0
        )
        wait_penalty = min(wait_minutes / 150.0, 1.0) * 0.28
        arrival_penalty = min(trip_hours / 8.0, 1.0) * 0.16
        verified_bonus = 0.06 if cand.platform_verified else 0.0
        infeasible_penalty = 0.50 if p_catch < 0.50 else 0.0
        composite_score = round(
            (p_catch * 1.0) - wait_penalty - arrival_penalty + verified_bonus - infeasible_penalty,
            4,
        )

        platform_value = cand.platform if cand.platform_verified else None
        platform_display = (
            f"Platform {cand.platform}"
            if (cand.platform_verified and cand.platform)
            else "Platform unverified — check station display"
        )

        scored.append(
            {
                "cand": cand,
                "p_catch": round(p_catch, 4),
                "wait_minutes": round(wait_minutes, 1),
                "expected_dep": expected_dep,
                "expected_arr": expected_arr,
                "platform_value": platform_value,
                "platform_display": platform_display,
                "score": composite_score,
            }
        )

    scored.sort(key=lambda item: (-item["score"], -item["p_catch"], item["wait_minutes"]))

    ranked: list[RankedAlternative] = []
    for idx, item in enumerate(scored, start=1):
        cand: CandidateTrain = item["cand"]
        is_simulated = cand.source.value in {"SIMULATION_REPLAY", "WHAT_IF_SIMULATION"}
        explanation = (
            f"Ranked #{idx}: {item['p_catch']:.0%} catch probability, "
            f"~{item['wait_minutes']:.0f} min wait, {item['platform_display'].lower()}."
        )
        ranked.append(
            RankedAlternative(
                train_number=cand.train_number,
                train_name=cand.train_name,
                scheduled_departure=cand.scheduled_departure,
                expected_departure=item["expected_dep"],
                scheduled_arrival=cand.scheduled_arrival,
                expected_arrival=item["expected_arr"],
                catch_probability=item["p_catch"],
                wait_minutes=item["wait_minutes"],
                platform=item["platform_value"],
                platform_verified=cand.platform_verified,
                platform_display=item["platform_display"],
                score=item["score"],
                rank=idx,
                explanation=explanation,
                source=cand.source,
                is_simulated=is_simulated,
            )
        )

    return tuple(ranked)


def _triangular_quantile(low: float, mode: float, high: float, u: float) -> float:
    """Inverse CDF of a triangular distribution on [low, high] with mode."""
    if high <= low:
        return low
    fc = (mode - low) / (high - low)
    if u < fc:
        return low + ((u * (high - low) * (mode - low)) ** 0.5)
    return high - (((1.0 - u) * (high - low) * (high - mode)) ** 0.5)
