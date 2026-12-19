from types import SimpleNamespace

import backend.lambdas.scheduled_monitor as monitor


class FakeRuntime:
    def __init__(self, journey):
        self.journey = journey
        self.deleted = []
        self.heartbeats = []

    def get_journey(self, journey_id):
        return self.journey

    def delete_schedule(self, journey_id):
        self.deleted.append(journey_id)
        return True

    def touch_schedule_heartbeat(self, journey_id, timestamp):
        self.heartbeats.append((journey_id, timestamp))


def test_scheduled_monitor_disarmed_cleanup(monkeypatch):
    runtime = FakeRuntime(SimpleNamespace(armed=False))
    monkeypatch.setattr(monitor, "create_runtime", lambda: runtime)

    result = monitor.lambda_handler({"journey_id": "j-01"})

    assert result["reason"] == "journey_disarmed_schedule_deleted"
    assert runtime.deleted == ["j-01"]


def test_scheduled_monitor_armed_heartbeat(monkeypatch):
    runtime = FakeRuntime(SimpleNamespace(armed=True))
    monkeypatch.setattr(monitor, "create_runtime", lambda: runtime)
    monkeypatch.setattr(monitor, "handle_risk_evaluation", lambda runtime, payload: {"state": "UNKNOWN"})

    result = monitor.lambda_handler({"journey_id": "j-02"})

    assert result["status"] == "completed"
    assert runtime.heartbeats[0][0] == "j-02"
