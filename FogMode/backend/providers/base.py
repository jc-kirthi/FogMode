"""Abstract contract for railway train status and schedule providers."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Optional, Protocol

from backend.core import DataSourceKind, TrainObservation


@dataclass(frozen=True)
class ProviderInfo:
    """Metadata describing a railway data provider and its verification status."""

    provider_id: str
    display_name: str
    source_kind: DataSourceKind
    is_live: bool
    configured: bool
    requires_api_key: bool
    rate_limit_note: str
    licensing_note: str
    status_detail: str


class RailwayDataProvider(Protocol):
    """Port implemented by replay, manual, and future live railway API adapters."""

    def info(self) -> ProviderInfo: ...

    def fetch_train_observation(
        self,
        *,
        train_number: str,
        journey_date: datetime,
        evaluated_at: datetime,
    ) -> Optional[TrainObservation]: ...
