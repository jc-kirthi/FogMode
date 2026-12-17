"""Scripted fog-night replay scenarios (clearly labelled as SIMULATION_REPLAY)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

from backend.core import (
    CandidateTrain,
    DataSourceKind,
    Journey,
    StationLayout,
    TrainLeg,
    TravellerProfile,
)

IST = timezone(timedelta(hours=5, minutes=30))


@dataclass(frozen=True)
class ReplayStep:
    """Single chronological event in a fog-night replay."""

    step_index: int
    label: str
    clock_label: str
    evaluated_at: datetime
    description: str
    ingest_payload: dict[str, Any]


@dataclass(frozen=True)
class ReplayScenario:
    """Complete replay definition including journey, backups, and timeline steps."""

    scenario_id: str
    title: str
    subtitle: str
    journey: Journey
    candidates: list[CandidateTrain]
    steps: list[ReplayStep]


def build_ananya_scenario(journey_id: str = "replay-ananya-fog-01") -> ReplayScenario:
    """Ananya's winter fog night from PPT Slides 01, 05, 06, and 14."""
    base = datetime(2026, 12, 18, 21, 0, tzinfo=IST)

    journey = Journey(
        journey_id=journey_id,
        title="Home for winter (Replay)",
        leg1=TrainLeg(
            train_number="12301",
            train_name="Howrah Rajdhani (Sim)",
            origin_station="NDLS",
            destination_station="CNB",
            scheduled_departure=base - timedelta(hours=4),
            scheduled_arrival=base + timedelta(minutes=40),  # 21:40
            platform="2",
            platform_verified=True,
        ),
        leg2=TrainLeg(
            train_number="12419",
            train_name="Gomti Express (Sim)",
            origin_station="CNB",
            destination_station="LKO",
            scheduled_departure=base + timedelta(minutes=65),  # 22:05
            scheduled_arrival=base + timedelta(hours=2, minutes=30),
            platform="4",
            platform_verified=True,
        ),
        junction_station="CNB",
        station_layout=StationLayout.MAJOR_JUNCTION_OVERBRIDGE,
        boarding_cutoff_minutes=3,
        traveller=TravellerProfile(
            elderly=True,
            luggage_count=2,
            heavy_luggage=True,
            wheelchair=False,
            alert_tone="standard",
            language="en",
            early_threshold_enabled=True,
        ),
        armed=True,
        status="ARMED",
        corridor_id="NDLS-CNB",
        created_at=base - timedelta(minutes=20),
    )

    candidates = [
        CandidateTrain(
            train_number="12004",
            train_name="Lucknow Shatabdi Backup (Sim)",
            origin_station="CNB",
            destination_station="LKO",
            scheduled_departure=base + timedelta(minutes=110),  # 22:50
            scheduled_arrival=base + timedelta(hours=3, minutes=5),
            estimated_delay_minutes=0.0,
            boarding_cutoff_minutes=3,
            platform="4",
            platform_verified=True,
            source=DataSourceKind.SIMULATION_REPLAY,
        ),
        CandidateTrain(
            train_number="15012",
            train_name="Overnight Mail (Sim)",
            origin_station="CNB",
            destination_station="LKO",
            scheduled_departure=base + timedelta(minutes=175),  # 23:55
            scheduled_arrival=base + timedelta(hours=5, minutes=15),  # 02:15
            estimated_delay_minutes=5.0,
            boarding_cutoff_minutes=3,
            platform="1",
            platform_verified=True,
            source=DataSourceKind.SIMULATION_REPLAY,
        ),
        CandidateTrain(
            train_number="14123",
            train_name="Late Night Passenger (Sim)",
            origin_station="CNB",
            destination_station="LKO",
            scheduled_departure=base + timedelta(minutes=185),  # 00:05
            scheduled_arrival=base + timedelta(hours=5, minutes=10),
            estimated_delay_minutes=5.0,
            boarding_cutoff_minutes=3,
            platform="7",
            platform_verified=False,  # Deliberately unverified to verify platform gating
            source=DataSourceKind.SIMULATION_REPLAY,
        ),
    ]

    t_2050 = base - timedelta(minutes=10)
    t_2105 = base + timedelta(minutes=5)
    t_2120 = base + timedelta(minutes=20)
    t_2130 = base + timedelta(minutes=30)
    t_2132 = base + timedelta(minutes=32)

    steps = [
        ReplayStep(
            step_index=0,
            label="CALM baseline",
            clock_label="20:50",
            evaluated_at=t_2050,
            description="Initial check: Leg 1 is on time (2 min old), Leg 2 +3 min. 25-min buffer looks safe.",
            ingest_payload={
                "journey_id": journey_id,
                "evaluated_at": t_2050.isoformat(),
                "leg1_observation": {
                    "train_number": "12301",
                    "observed_at": (t_2050 - timedelta(minutes=2)).isoformat(),
                    "delay_minutes": 0.0,
                    "source": DataSourceKind.SIMULATION_REPLAY.value,
                    "source_name": "Fog Night Replay",
                    "platform": "2",
                    "platform_verified": True,
                },
                "leg2_observation": {
                    "train_number": "12419",
                    "observed_at": (t_2050 - timedelta(minutes=2)).isoformat(),
                    "delay_minutes": 3.0,
                    "source": DataSourceKind.SIMULATION_REPLAY.value,
                    "source_name": "Fog Night Replay",
                    "platform": "4",
                    "platform_verified": True,
                },
            },
        ),
        ReplayStep(
            step_index=1,
            label="WATCH narrowing buffer",
            clock_label="21:05",
            evaluated_at=t_2105,
            description="Leg 1 slows to +12 min (age 3 min) while Leg 2 slips +10 min. Elder + luggage walk narrows margin -> WATCH.",
            ingest_payload={
                "journey_id": journey_id,
                "evaluated_at": t_2105.isoformat(),
                "leg1_observation": {
                    "train_number": "12301",
                    "observed_at": (t_2105 - timedelta(minutes=3)).isoformat(),
                    "delay_minutes": 12.0,
                    "source": DataSourceKind.SIMULATION_REPLAY.value,
                    "source_name": "Fog Night Replay",
                    "platform": "2",
                    "platform_verified": True,
                },
                "leg2_observation": {
                    "train_number": "12419",
                    "observed_at": (t_2105 - timedelta(minutes=2)).isoformat(),
                    "delay_minutes": 10.0,
                    "source": DataSourceKind.SIMULATION_REPLAY.value,
                    "source_name": "Fog Night Replay",
                    "platform": "4",
                    "platform_verified": True,
                },
            },
        ),
        ReplayStep(
            step_index=2,
            label="UNKNOWN stale feed",
            clock_label="21:20",
            evaluated_at=t_2120,
            description="Train feed goes silent for 14 min (last update 21:06). Uncertainty widens; Dhundh reports UNKNOWN rather than safe.",
            ingest_payload={
                "journey_id": journey_id,
                "evaluated_at": t_2120.isoformat(),
                "leg1_observation": {
                    "train_number": "12301",
                    "observed_at": (t_2105 + timedelta(minutes=1)).isoformat(),  # 21:06 -> 14 min old at 21:20
                    "delay_minutes": 12.0,
                    "source": DataSourceKind.SIMULATION_REPLAY.value,
                    "source_name": "Fog Night Replay",
                    "platform": "2",
                    "platform_verified": True,
                },
            },
        ),
        ReplayStep(
            step_index=3,
            label="ACT corridor escalation",
            clock_label="21:30",
            evaluated_at=t_2130,
            description="Feed stays silent (24 min old) while Leg 2 is back near schedule and two upstream trains on NDLS–CNB corridor slip 40+ min late -> ACT with verified 22:50 backup.",
            ingest_payload={
                "journey_id": journey_id,
                "evaluated_at": t_2130.isoformat(),
                "leg2_observation": {
                    "train_number": "12419",
                    "observed_at": (t_2130 - timedelta(minutes=2)).isoformat(),
                    "delay_minutes": 4.0,
                    "source": DataSourceKind.SIMULATION_REPLAY.value,
                    "source_name": "Fog Night Replay",
                    "platform": "4",
                    "platform_verified": True,
                },
                "corridor_observations": [
                    {
                        "train_number": "12305",
                        "train_name": "Kolkata Rajdhani (Sim)",
                        "corridor_id": "NDLS-CNB",
                        "delay_minutes": 46.0,
                        "observed_at": (t_2130 - timedelta(minutes=4)).isoformat(),
                        "source": DataSourceKind.SIMULATION_REPLAY.value,
                        "distance_ahead_km": 32.0,
                    },
                    {
                        "train_number": "12560",
                        "train_name": "Shiv Ganga Express (Sim)",
                        "corridor_id": "NDLS-CNB",
                        "delay_minutes": 52.0,
                        "observed_at": (t_2130 - timedelta(minutes=3)).isoformat(),
                        "source": DataSourceKind.SIMULATION_REPLAY.value,
                        "distance_ahead_km": 58.0,
                    },
                ],
            },
        ),
        ReplayStep(
            step_index=4,
            label="Deduplicated retry check",
            clock_label="21:32",
            evaluated_at=t_2132,
            description="Duplicate scheduler/retry tick arrives 2 min later; conditional write & hysteresis suppress repeat SNS alert.",
            ingest_payload={
                "journey_id": journey_id,
                "evaluated_at": t_2132.isoformat(),
            },
        ),
    ]

    return ReplayScenario(
        scenario_id="ananya_winter_fog",
        title="Ananya's Winter Fog Night (PPT Worked Example)",
        subtitle="NDLS → CNB → LKO · Elder + 2 bags · CALM → WATCH → UNKNOWN (stale) → ACT + 22:50 backup",
        journey=journey,
        candidates=candidates,
        steps=steps,
    )


def build_platform_shift_scenario(
    journey_id: str = "replay-platform-shift-01",
) -> ReplayScenario:
    """Secondary replay demonstrating Platform Change Assistant + Leg 2 cushion."""
    base = datetime(2026, 12, 19, 19, 0, tzinfo=IST)
    journey = Journey(
        journey_id=journey_id,
        title="Platform Shift & Corridor Fog (Replay)",
        leg1=TrainLeg(
            train_number="12033",
            train_name="Kanpur Shatabdi (Sim)",
            origin_station="NDLS",
            destination_station="CNB",
            scheduled_departure=base - timedelta(hours=3),
            scheduled_arrival=base + timedelta(minutes=30),
            platform="4",
            platform_verified=True,
        ),
        leg2=TrainLeg(
            train_number="12179",
            train_name="Agra Intercity (Sim)",
            origin_station="CNB",
            destination_station="LKO",
            scheduled_departure=base + timedelta(minutes=52),  # 22m buffer
            scheduled_arrival=base + timedelta(hours=2),
            platform="4",
            platform_verified=True,
        ),
        junction_station="CNB",
        station_layout=StationLayout.MAJOR_JUNCTION_OVERBRIDGE,
        boarding_cutoff_minutes=3,
        traveller=TravellerProfile(
            elderly=False,
            luggage_count=1,
            heavy_luggage=False,
            wheelchair=True,
            alert_tone="standard",
            language="en",
            early_threshold_enabled=True,
        ),
        armed=True,
        status="ARMED",
        corridor_id="NDLS-CNB-EVENING",
        created_at=base - timedelta(minutes=15),
    )
    candidates = [
        CandidateTrain(
            train_number="12593",
            train_name="LKO Garib Rath (Sim)",
            origin_station="CNB",
            destination_station="LKO",
            scheduled_departure=base + timedelta(minutes=105),
            scheduled_arrival=base + timedelta(hours=2, minutes=45),
            estimated_delay_minutes=0.0,
            boarding_cutoff_minutes=3,
            platform="6",
            platform_verified=True,
            source=DataSourceKind.SIMULATION_REPLAY,
        )
    ]

    t0 = base - timedelta(minutes=5)
    t1 = base + timedelta(minutes=5)
    steps = [
        ReplayStep(
            step_index=0,
            label="Same-platform CALM",
            clock_label="18:55",
            evaluated_at=t0,
            description="Same verified platform (PF 4 → PF 4) keeps wheelchair transfer manageable despite +6 min delay.",
            ingest_payload={
                "journey_id": journey_id,
                "evaluated_at": t0.isoformat(),
                "leg1_observation": {
                    "train_number": "12033",
                    "observed_at": (t0 - timedelta(minutes=2)).isoformat(),
                    "delay_minutes": 6.0,
                    "source": DataSourceKind.SIMULATION_REPLAY.value,
                    "source_name": "Platform Shift Replay",
                    "platform": "4",
                    "platform_verified": True,
                },
            },
        ),
        ReplayStep(
            step_index=1,
            label="Platform change -> ACT",
            clock_label="19:05",
            evaluated_at=t1,
            description="Leg 2 shifts from PF 4 to PF 9 requiring wheelchair ramp/lift overbridge -> transfer jumps and triggers alert.",
            ingest_payload={
                "journey_id": journey_id,
                "evaluated_at": t1.isoformat(),
                "platform_update": {
                    "leg": "leg2",
                    "platform": "9",
                    "verified": True,
                },
            },
        ),
    ]
    return ReplayScenario(
        scenario_id="platform_shift_wheelchair",
        title="Platform Shift with Wheelchair Transfer (Replay)",
        subtitle="Same-platform PF 4 → PF 9 change triggers immediate transfer & risk recalculation",
        journey=journey,
        candidates=candidates,
        steps=steps,
    )


SCENARIOS: dict[str, callable] = {
    "ananya_winter_fog": build_ananya_scenario,
    "platform_shift_wheelchair": build_platform_shift_scenario,
}


def list_scenarios_metadata() -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    for sid, builder in SCENARIOS.items():
        sc = builder()
        out.append(
            {
                "scenario_id": sid,
                "title": sc.title,
                "subtitle": sc.subtitle,
                "step_count": str(len(sc.steps)),
                "is_simulated": "true",
            }
        )
    return out
