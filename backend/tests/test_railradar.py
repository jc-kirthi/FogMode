from datetime import datetime, timezone

import requests

from backend.providers.railradar import (
    RailRadarError,
    RailRadarProvider,
    normalize_railradar_response,
)


class FakeResponse:
    def __init__(self, status_code, payload=None, json_error=False):
        self.status_code = status_code
        self._payload = payload
        self._json_error = json_error

    def json(self):
        if self._json_error:
            raise ValueError("invalid json")
        return self._payload


class FakeSession:
    def __init__(self, response):
        self.response = response

    def get(self, *args, **kwargs):
        return self.response


def test_normalize_railradar_missing_fields_without_fabricating_delay():
    normalized = normalize_railradar_response(
        "12301",
        {
            "data": {
                "trainNumber": "12301",
                "lastUpdatedAt": "2026-12-20T08:00:00Z",
                "isLive": True,
                "status": "running",
                "currentLocation": {"stationName": "Delhi"},
                "nextHalt": {"stationName": "Ghaziabad", "sequence": 2},
            },
        },
        datetime(2026, 12, 20, 8, 1, tzinfo=timezone.utc),
    )
    assert normalized is not None
    assert normalized["provider"] == "RailRadar"
    assert normalized["delay_minutes"] is None
    assert normalized["current_location"] == "Delhi"


def test_normalize_railradar_requires_provider_timestamp():
    assert normalize_railradar_response("12301", {"data": {"delayMinutes": 5}}) is None


def test_railradar_auth_and_rate_limit_errors():
    auth = RailRadarProvider("secret", session=FakeSession(FakeResponse(401)))
    try:
        auth.fetch_live("12301")
    except RailRadarError:
        pass
    else:
        raise AssertionError("Expected authentication error")

    limited = RailRadarProvider("secret", session=FakeSession(FakeResponse(429)))
    try:
        limited.fetch_live("12301")
    except RailRadarError:
        pass
    else:
        raise AssertionError("Expected rate-limit error")


def test_railradar_valid_response():
    provider = RailRadarProvider(
        "secret",
        session=FakeSession(
            FakeResponse(
                200,
                {
                    "data": {
                        "train_number": "12301",
                        "timestamp": "2026-12-20T08:00:00Z",
                        "delayMinutes": 12,
                        "isLive": True,
                        "status": "running",
                        "lastUpdatedAt": "2026-12-20T08:00:00Z",
                        "currentLocation": {"stationName": "Delhi"},
                        "nextHalt": {"stationName": "Ghaziabad", "sequence": 2},
                        "route": [{"sequence": 2, "platform": "4"}],
                    }
                },
            )
        ),
    )
    result = provider.fetch_live("12301")
    assert result["train_number"] == "12301"
    assert result["delay_minutes"] == 12
    assert result["platform"] == "4"
