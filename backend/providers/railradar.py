"""RailRadar provider adapter."""

from __future__ import annotations

import logging
import time
from datetime import datetime, timezone
from typing import Any

import requests

logger = logging.getLogger("dhundh.providers.railradar")


class RailRadarError(RuntimeError):
    pass


def _parse_datetime(value: Any) -> datetime | None:
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed


def _find(mapping: dict[str, Any], *names: str) -> Any:
    direct = {str(key): value for key, value in mapping.items()}
    normalized = {
        str(key).lower().replace("-", "_"): value
        for key, value in mapping.items()
    }
    for name in names:
        if name in direct:
            return direct[name]
        normalized_name = name.lower().replace("-", "_")
        if normalized_name in normalized:
            return normalized[normalized_name]
    for value in mapping.values():
        if isinstance(value, dict):
            found = _find(value, *names)
            if found is not None:
                return found
    return None


def normalize_railradar_response(
    train_number: str,
    payload: dict[str, Any],
    retrieved_at: datetime | None = None,
) -> dict[str, Any] | None:
    if not isinstance(payload, dict):
        return None
    data = payload.get("data") if isinstance(payload.get("data"), dict) else payload
    if not isinstance(data, dict):
        return None

    provider_timestamp = _find(
        data, "lastUpdatedAt", "last_updated_at", "provider_timestamp", "observed_at"
    )
    if provider_timestamp is None and isinstance(payload.get("meta"), dict):
        provider_timestamp = _find(payload["meta"], "timestamp", "provider_timestamp")
    observed_at = _parse_datetime(provider_timestamp)
    if observed_at is None:
        return None

    is_live = _find(data, "isLive", "is_live")
    status = _find(data, "status")
    if is_live is not True:
        return None
    if isinstance(status, str) and status.lower() not in {"running", "live"}:
        return None

    tracking_mode = _find(data, "tracking_mode", "trackingmode", "tracking")
    if tracking_mode is None:
        tracking_mode = _find(data, "trackingMode")
    gps = _find(data, "gps", "gps_status")
    if tracking_mode is None and isinstance(gps, dict):
        tracking_mode = _find(gps, "mode", "status")

    raw_delay = _find(data, "delayMinutes", "delay_minutes", "delay", "late_by", "lateness")
    try:
        delay = None if raw_delay is None else float(raw_delay)
    except (TypeError, ValueError):
        delay = None
    if delay is not None and delay < 0:
        return None

    location = _find(data, "currentLocation", "current_location", "current_station", "location", "position")
    if isinstance(location, dict):
        location = _find(location, "stationName", "station_name", "name")
    next_halt = _find(data, "nextHalt", "next_halt", "next_station", "next_stop")
    next_station = (
        _find(next_halt, "stationName", "station_name", "name")
        if isinstance(next_halt, dict)
        else next_halt
    )

    eta = _find(data, "estimatedArrival", "estimated_arrival", "eta", "expected_arrival")
    platform = _find(data, "platform", "platform_number")
    if platform is None and isinstance(next_halt, dict):
        route = _find(data, "route")
        sequence = _find(next_halt, "sequence")
        if isinstance(route, list):
            for stop in route:
                if isinstance(stop, dict) and (sequence is None or _find(stop, "sequence") == sequence):
                    platform = _find(stop, "platform", "platform_number")
                    if eta is None:
                        eta = _find(
                            stop,
                            "actualArrival",
                            "estimatedArrival",
                            "scheduledArrival",
                            "eta",
                        )
                    break

    return {
        "train_number": str(
            _find(data, "trainNumber", "train_number", "train_no", "train") or train_number
        ),
        "provider": "RailRadar",
        "current_location": location,
        "next_station": next_station,
        "delay_minutes": delay,
        "estimated_arrival": eta,
        "platform": str(platform) if platform is not None else None,
        "tracking_mode": str(tracking_mode) if tracking_mode is not None else None,
        "provider_timestamp": observed_at.isoformat(),
        "retrieved_at": (retrieved_at or datetime.now(timezone.utc)).isoformat(),
        "is_live": True,
    }


class RailRadarProvider:
    provider_id = "railradar"
    source_kind = "LIVE_FEED"

    def __init__(
        self,
        api_key: str,
        base_url: str = "https://api.railradar.in",
        timeout_seconds: float = 10,
        session: requests.Session | None = None,
    ) -> None:
        if not api_key:
            raise ValueError("RailRadar API key is required")
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")
        self.timeout_seconds = timeout_seconds
        self.session = session or requests.Session()

    def fetch_live(self, train_number: str) -> dict[str, Any]:
        train_number = str(train_number).strip()
        if not train_number:
            raise ValueError("train_number is required")
        url = f"{self.base_url}/v1/trains/{train_number}/live"
        headers = {"Accept": "application/json", "Authorization": f"Bearer {self.api_key}"}
        response = None
        for attempt in range(2):
            try:
                response = self.session.get(url, headers=headers, timeout=self.timeout_seconds)
            except requests.exceptions.RequestException as exc:
                if attempt == 1:
                    raise RailRadarError("RailRadar connection timed out or failed") from exc
                time.sleep(1)
                continue
            if response.status_code == 429:
                raise RailRadarError("RailRadar quota/rate limit reached")
            if response.status_code >= 500:
                if attempt == 0:
                    time.sleep(1)
                    continue
                raise RailRadarError("RailRadar upstream error")
            break
        if response is None:
            raise RailRadarError("RailRadar request failed")
        if response.status_code in {401, 403}:
            raise RailRadarError("RailRadar authentication failed")
        if response.status_code == 404:
            raise RailRadarError("RailRadar train not found")
        if response.status_code >= 400:
            raise RailRadarError(f"RailRadar request failed ({response.status_code})")
        try:
            payload = response.json()
        except (requests.exceptions.JSONDecodeError, ValueError) as exc:
            raise RailRadarError("RailRadar returned invalid JSON") from exc
        if not isinstance(payload, dict):
            raise RailRadarError("RailRadar returned an invalid response")

        normalized = normalize_railradar_response(
            train_number,
            payload,
            datetime.now(timezone.utc),
        )
        if normalized is None:
            raise RailRadarError("RailRadar response has no valid provider timestamp")
        return normalized
