from datetime import datetime, timedelta, timezone
import time

from backend.providers import (
    call_with_timeout,
    normalize_observation,
    observation_freshness_status,
)


def test_provider_normalizes_valid_and_malformed_observations():
    valid = normalize_observation(
        {
            "train_number": "12301",
            "observed_at": "2026-12-18T21:00:00+00:00",
            "delay_minutes": 12,
            "source": "LIVE_FEED",
            "source_name": "Mock authorized provider",
            "platform": "4",
            "platform_verified": True,
        }
    )
    assert valid is not None
    assert valid.train_number == "12301"
    assert valid.delay_minutes == 12
    assert normalize_observation({"train_number": "12301"}) is None
    assert normalize_observation(
        {
            "train_number": "12301",
            "observed_at": "not-a-date",
            "delay_minutes": 12,
            "source": "LIVE_FEED",
            "source_name": "Mock",
        }
    ) is None


def test_provider_freshness_missing_and_timeout():
    now = datetime(2026, 12, 18, 21, 0, tzinfo=timezone.utc)
    assert observation_freshness_status(now - timedelta(minutes=5), now) == "LIVE"
    assert observation_freshness_status(now - timedelta(minutes=8), now) == "ESTIMATED"
    assert observation_freshness_status(now - timedelta(minutes=15), now) == "STALE"

    try:
        call_with_timeout(lambda: time.sleep(0.2), 0.01)
    except TimeoutError:
        pass
    else:
        raise AssertionError("Expected provider timeout")
