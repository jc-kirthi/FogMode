"""Registry summarizing configured and available railway data providers."""

from __future__ import annotations

from dataclasses import asdict
from typing import Any

from .replay_provider import (
    IndianRailwaysLiveStubProvider,
    ManualIngestProvider,
    SimulationReplayProvider,
)


def get_provider_registry_summary() -> dict[str, Any]:
    """Return honest provider capabilities and live-feed connection status."""
    providers = [
        SimulationReplayProvider().info(),
        ManualIngestProvider().info(),
        IndianRailwaysLiveStubProvider().info(),
    ]
    live_connected = any(p.is_live and p.configured for p in providers)
    return {
        "live_feed_connected": live_connected,
        "active_mode": "LIVE_FEED" if live_connected else "SIMULATION_AND_MANUAL",
        "labelling_policy": {
            "LIVE": "Direct authorized feed <= 6 min old",
            "ESTIMATED": "Feed 6-12 min old or corridor heuristic prior",
            "STALE": "Feed >= 12 min old or missing observation",
            "SIMULATION": "Scripted replay or What-If scenario (never presented as live)",
        },
        "providers": [
            {**asdict(p), "source_kind": p.source_kind.value} for p in providers
        ],
    }
