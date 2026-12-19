from datetime import datetime, timezone

from backend.lambdas.notifier import handle_notifier


class FakeNotifierRuntime:
    def __init__(self):
        self.notifications = []
        self.metrics = []

    def get_journey(self, journey_id):
        from backend.core.models import Journey, StationLayout, TrainLeg, TravellerProfile

        now = datetime.now(timezone.utc)
        return Journey(
            journey_id=journey_id,
            title="Fallback Test",
            leg1=TrainLeg("12301", "Test Leg 1", "NDLS", "CNB", now, now),
            leg2=TrainLeg("12419", "Test Leg 2", "CNB", "LKO", now, now),
            junction_station="CNB",
            station_layout=StationLayout.MAJOR_JUNCTION_OVERBRIDGE,
            traveller=TravellerProfile(sns_push_enabled=True),
            owner_id="user-a",
        )

    def get_alert_state(self, journey_id):
        return None

    def compare_and_set_alert_state(self, **kwargs):
        return True

    def conditional_put_alert_state(self, **kwargs):
        return True

    def publish_sns_alert(self, **kwargs):
        raise RuntimeError("SNS unavailable")

    def record_notification(self, entry):
        self.notifications.append(entry)

    def record_metric(self, name, value, dimensions=None):
        self.metrics.append((name, value, dimensions))


def test_notifier_persists_in_app_fallback_when_sns_fails():
    runtime = FakeNotifierRuntime()
    envelope = {
        "journey_id": "j-fallback",
        "state": "ACT",
        "p_miss": 0.75,
        "alert_decision": {
            "should_notify": True,
            "dedup_key": "j-fallback:ACT:none:75",
            "reason": "Test",
            "tone": "standard",
        },
        "evaluated_at": "2026-12-18T21:00:00+00:00",
        "top_alternative": None,
        "is_simulated": True,
        "data_label": "Simulation",
    }

    result = handle_notifier(runtime, envelope)

    assert result["dispatched"] is True
    assert runtime.notifications
    assert runtime.notifications[0]["delivery_mode"] == "IN_APP_FALLBACK"
