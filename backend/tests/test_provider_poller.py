import backend.lambdas.provider_poller as poller


def test_disabled_provider_delegates_to_scheduled_monitor(monkeypatch):
    monkeypatch.setenv("RAILWAY_PROVIDER_ENABLED", "false")
    monkeypatch.setenv("SCHEDULED_MONITOR_LAMBDA_ARN", "arn:aws:lambda:ap-south-1:123:function:monitor")

    calls = []

    def fake_invoke(arn, payload):
        calls.append((arn, payload))
        return {"status": "completed"}

    monkeypatch.setattr(poller, "_invoke", fake_invoke)

    result = poller.lambda_handler({"journey_id": "journey-1"}, None)

    assert result == {"status": "completed"}
    assert calls == [
        (
            "arn:aws:lambda:ap-south-1:123:function:monitor",
            {"journey_id": "journey-1", "source": "provider_poller_disabled"},
        )
    ]


def test_missing_journey_id_does_not_require_aws(monkeypatch):
    monkeypatch.delenv("RAILWAY_PROVIDER_ENABLED", raising=False)

    assert poller.lambda_handler({}, None) == {
        "status": "failed",
        "reason": "journey_id_required",
    }
