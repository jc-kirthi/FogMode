"""Provider-neutral railway observation interfaces."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FuturesTimeoutError
from typing import Callable, Protocol, Sequence, TypeVar


class ProviderUnavailableError(RuntimeError):
    pass


@dataclass(frozen=True)
class ProviderHealth:
    available: bool
    status: str
    checked_at: datetime
    detail: str | None = None


@dataclass(frozen=True)
class RailwayObservation:
    train_number: str
    observed_at: datetime
    delay_minutes: float
    source: str
    source_name: str
    platform: str | None = None
    platform_verified: bool = False


class RailwayProvider(Protocol):
    provider_id: str
    source_kind: str

    def health(self) -> ProviderHealth: ...

    def fetch_observations(self, train_numbers: Sequence[str]) -> list[RailwayObservation]: ...


def normalize_observation(raw: object) -> RailwayObservation | None:
    if not isinstance(raw, dict):
        return None
    try:
        train_number = str(raw["train_number"]).strip()
        observed_at = datetime.fromisoformat(str(raw["observed_at"]).replace("Z", "+00:00"))
        delay_minutes = float(raw["delay_minutes"])
        source = str(raw["source"])
        source_name = str(raw["source_name"]).strip()
    except (KeyError, TypeError, ValueError):
        return None
    if not train_number or not source_name or source not in {"LIVE_FEED", "SIMULATION_REPLAY", "USER_INPUT"}:
        return None
    if delay_minutes < 0 or delay_minutes != delay_minutes:
        return None
    return RailwayObservation(
        train_number=train_number,
        observed_at=observed_at,
        delay_minutes=delay_minutes,
        source=source,
        source_name=source_name,
        platform=str(raw["platform"]) if raw.get("platform") is not None else None,
        platform_verified=bool(raw.get("platform_verified", False)),
    )


T = TypeVar("T")


def call_with_timeout(operation: Callable[[], T], timeout_seconds: float) -> T:
    if timeout_seconds <= 0:
        raise ValueError("timeout_seconds must be positive")
    with ThreadPoolExecutor(max_workers=1) as executor:
        future = executor.submit(operation)
        try:
            return future.result(timeout=timeout_seconds)
        except FuturesTimeoutError as exc:
            raise TimeoutError(f"Provider operation timed out after {timeout_seconds}s") from exc


def observation_freshness_status(
    observed_at: datetime,
    evaluated_at: datetime,
    *,
    stale_after_minutes: float = 12.0,
    estimated_after_minutes: float = 6.0,
) -> str:
    age_minutes = max(0.0, (evaluated_at - observed_at).total_seconds() / 60.0)
    if age_minutes >= stale_after_minutes:
        return "STALE"
    if age_minutes >= estimated_after_minutes:
        return "ESTIMATED"
    return "LIVE"
