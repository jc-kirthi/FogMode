"""Built-in replay, manual ingest, and unconfigured live Indian Railways stub providers."""

from __future__ import annotations

import os
from datetime import datetime
from typing import Optional

from backend.core import DataSourceKind, TrainObservation

from .base import ProviderInfo


class SimulationReplayProvider:
    """Scripted fog-night replay provider (explicitly labelled SIMULATION_REPLAY)."""

    def info(self) -> ProviderInfo:
        return ProviderInfo(
            provider_id="simulation_replay",
            display_name="Fog-Night Replay Simulator",
            source_kind=DataSourceKind.SIMULATION_REPLAY,
            is_live=False,
            configured=True,
            requires_api_key=False,
            rate_limit_note="Unlimited (local deterministic scenarios)",
            licensing_note="Simulated data for local validation and demonstration",
            status_detail="Active — runs ananya_winter_fog and platform_shift_wheelchair scenarios.",
        )

    def fetch_train_observation(
        self,
        *,
        train_number: str,
        journey_date: datetime,
        evaluated_at: datetime,
    ) -> Optional[TrainObservation]:
        # Replay observations are injected chronologically by backend.replay.engine.
        return None


class ManualIngestProvider:
    """User/operator manual observation injection provider."""

    def info(self) -> ProviderInfo:
        return ProviderInfo(
            provider_id="manual_ingest",
            display_name="Manual Observation & Platform Feed",
            source_kind=DataSourceKind.USER_INPUT,
            is_live=False,
            configured=True,
            requires_api_key=False,
            rate_limit_note="Local API rate-controlled",
            licensing_note="Operator or passenger-entered updates",
            status_detail="Active via POST /api/ingest/observation and platform-change endpoints.",
        )

    def fetch_train_observation(
        self,
        *,
        train_number: str,
        journey_date: datetime,
        evaluated_at: datetime,
    ) -> Optional[TrainObservation]:
        return None


class IndianRailwaysLiveStubProvider:
    """Adapter slot for an official/authorized Indian Railways live running-status API.

    Honest behavior:
    - Does NOT scrape NTES or fabricate live train data.
    - Remains disabled unless DHUNDH_LIVE_RAIL_API_KEY and DHUNDH_LIVE_RAIL_API_URL are set.
    - When configured in future deployments, responses must be stamped DataSourceKind.LIVE_FEED
      with strict age-based freshness checks (Live <=6m, Estimated 6-12m, Stale >=12m).
    """

    def info(self) -> ProviderInfo:
        api_key = os.getenv("DHUNDH_LIVE_RAIL_API_KEY", "").strip()
        api_url = os.getenv("DHUNDH_LIVE_RAIL_API_URL", "").strip()
        configured = bool(api_key and api_url)
        return ProviderInfo(
            provider_id="indian_railways_live",
            display_name="Live Railway Running-Status Adapter (CRIS/NTES or Partner API)",
            source_kind=DataSourceKind.LIVE_FEED,
            is_live=configured,
            configured=configured,
            requires_api_key=True,
            rate_limit_note="Provider-dependent (typically 60-300 req/min on commercial tiers)",
            licensing_note="Requires authorized CRIS/IRCTC partner agreement or licensed aggregator key",
            status_detail=(
                "Configured via DHUNDH_LIVE_RAIL_API_URL"
                if configured
                else "Not connected — no live railway API key configured; falling back to Simulation/Manual feeds."
            ),
        )

    def fetch_train_observation(
        self,
        *,
        train_number: str,
        journey_date: datetime,
        evaluated_at: datetime,
    ) -> Optional[TrainObservation]:
        info = self.info()
        if not info.configured:
            return None
        # Live HTTP client integration intentionally requires an authorized endpoint contract
        # before enabling network calls.
        raise NotImplementedError(
            "Configure a verified provider client implementation before enabling live railway fetches."
        )
