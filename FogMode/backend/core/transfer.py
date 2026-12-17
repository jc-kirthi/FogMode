"""Traveller- and station-aware platform transfer time estimation."""

from __future__ import annotations

from typing import Optional

from .models import Journey, StationLayout, TransferEstimate, TravellerProfile

# Base walk time ranges (min, mode, max) in minutes across different platforms
_LAYOUT_BASE_RANGES: dict[StationLayout, tuple[float, float, float]] = {
    StationLayout.SMALL_SINGLE_OVERBRIDGE: (4.0, 6.0, 9.0),
    StationLayout.MAJOR_JUNCTION_OVERBRIDGE: (6.0, 8.5, 11.5),
    StationLayout.SUBWAY_ESCALATOR: (5.0, 7.0, 10.0),
    StationLayout.TERMINAL_CONCOURSE: (7.0, 10.0, 14.0),
}

_SAME_PLATFORM_BASE: tuple[float, float, float] = (1.5, 2.5, 4.0)


def _normalize_platform(platform: Optional[str]) -> Optional[str]:
    if platform is None:
        return None
    cleaned = platform.strip().upper()
    return cleaned if cleaned else None


def estimate_transfer_time(
    journey: Journey,
    *,
    leg1_platform_override: Optional[str] = None,
    leg1_platform_verified_override: Optional[bool] = None,
    leg2_platform_override: Optional[str] = None,
    leg2_platform_verified_override: Optional[bool] = None,
    extra_transfer_minutes: float = 0.0,
) -> TransferEstimate:
    """Estimate platform transfer duration (min, mode, max) for station and traveller.

    Reflects PPT Slide 01/04/06/14:
    - Platform change is never a fixed 5 minutes.
    - Elder, luggage, and wheelchair travellers require substantially longer transfer bounds.
    - Same-platform verified transfers reduce walk time significantly.
    - Unverified platform assignments add buffer uncertainty.
    """
    p1 = _normalize_platform(
        leg1_platform_override if leg1_platform_override is not None else journey.leg1.platform
    )
    p2 = _normalize_platform(
        leg2_platform_override if leg2_platform_override is not None else journey.leg2.platform
    )
    v1 = (
        leg1_platform_verified_override
        if leg1_platform_verified_override is not None
        else journey.leg1.platform_verified
    )
    v2 = (
        leg2_platform_verified_override
        if leg2_platform_verified_override is not None
        else journey.leg2.platform_verified
    )

    platforms_verified = bool(v1 and v2 and p1 is not None and p2 is not None)
    same_platform = bool(platforms_verified and p1 == p2)

    factors: list[str] = []

    if same_platform:
        t_min, t_mode, t_max = _SAME_PLATFORM_BASE
        factors.append(f"Same verified platform (PF {p1}) — minimal walk")
    else:
        t_min, t_mode, t_max = _LAYOUT_BASE_RANGES[journey.station_layout]
        if p1 and p2 and platforms_verified:
            factors.append(
                f"Platform transfer PF {p1} → PF {p2} ({journey.station_layout.value.replace('_', ' ')})"
            )
        else:
            # Unverified platforms can require a last-minute overbridge change
            t_mode += 1.0
            t_max += 2.5
            factors.append(
                "Platform assignment unverified — added overbridge contingency"
            )

    traveller: TravellerProfile = journey.traveller

    # Traveller mobility adjustments: calibrated so major junction + elder + luggage
    # lands around 14-20 min (matching Slides 06 & 14).
    if traveller.elderly:
        factor_min = 2.5 if same_platform else 4.5
        factor_mode = 3.5 if same_platform else 5.5
        factor_max = 4.5 if same_platform else 6.0
        t_min += factor_min
        t_mode += factor_mode
        t_max += factor_max
        factors.append("Elderly passenger pace (+4–6 min)")

    if traveller.has_luggage:
        bags = max(1, traveller.luggage_count)
        heavy_bonus = 1.0 if traveller.heavy_luggage else 0.0
        if same_platform:
            t_min += 1.0
            t_mode += 1.5 + 0.5 * heavy_bonus
            t_max += 2.0 + heavy_bonus
        else:
            t_min += min(3.5, 2.0 + 0.75 * bags)
            t_mode += min(4.5, 2.5 + 0.85 * bags) + heavy_bonus
            t_max += min(5.5, 2.5 + 1.0 * bags) + heavy_bonus
        bag_label = f"{bags} bag{'s' if bags > 1 else ''}"
        factors.append(f"Luggage handling ({bag_label})")

    if traveller.wheelchair:
        if same_platform:
            t_min += 2.0
            t_mode += 3.0
            t_max += 4.5
            factors.append("Wheelchair boarding assistance (+2–4.5 min)")
        else:
            t_min += 6.0
            t_mode += 8.5
            t_max += 12.0
            factors.append("Wheelchair ramp/lift & escort transfer (+6–12 min)")

    if traveller.walking_speed == "slow":
        delta_min, delta_mode, delta_max = (1.0, 1.5, 2.0) if same_platform else (2.0, 3.0, 4.0)
        t_min += delta_min
        t_mode += delta_mode
        t_max += delta_max
        factors.append(f"Slow walking pace (+{delta_min:.0f}–{delta_max:.0f} min)")
    elif traveller.walking_speed == "brisk":
        delta_min, delta_mode, delta_max = (0.5, 0.5, 1.0) if same_platform else (1.0, 1.5, 2.0)
        t_min = max(1.0, t_min - delta_min)
        t_mode = max(t_min + 0.5, t_mode - delta_mode)
        t_max = max(t_mode + 0.5, t_max - delta_max)
        factors.append(f"Brisk walking pace (-{delta_min:.0f}–{delta_max:.0f} min)")

    if extra_transfer_minutes != 0.0:
        t_min = max(1.0, t_min + extra_transfer_minutes)
        t_mode = max(t_min + 0.5, t_mode + extra_transfer_minutes)
        t_max = max(t_mode + 0.5, t_max + extra_transfer_minutes)
        sign = "+" if extra_transfer_minutes > 0 else ""
        factors.append(f"Manual/What-If transfer adjustment ({sign}{extra_transfer_minutes:.0f} min)")

    return TransferEstimate(
        min_minutes=round(t_min, 1),
        mode_minutes=round(t_mode, 1),
        max_minutes=round(t_max, 1),
        same_platform=same_platform,
        platform_verified=platforms_verified,
        from_platform=p1 if v1 else None,
        to_platform=p2 if v2 else None,
        factors=tuple(factors),
    )
